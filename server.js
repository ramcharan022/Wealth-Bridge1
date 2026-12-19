require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { rateLimit } = require('express-rate-limit');
const connectDB = require('./config/db');
const { User } = require('./models');
const { readCookie } = require('./utils/sessionCookie');
const { isRevoked, digest } = require('./utils/revokedSessions');

const app = express();
const httpServer = http.createServer(app);
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin) || (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):517[3-9]$/.test(origin))) return callback(null, true);
    return callback(new Error('This origin is not allowed by the server.'));
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts. Try again later.' }
});
app.use('/api/auth', authRateLimiter);

const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] }
});
app.set('io', io);

io.use(async (socket, next) => {
  let payload, token;
  try {
    const origin = socket.handshake.headers.origin;
    if (origin && !allowedOrigins.includes(origin) && !(process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):517[3-9]$/.test(origin))) return next(new Error('Origin not allowed.'));
    token = readCookie(socket.handshake.headers.cookie) || socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required.'));
    payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'wealthbridge', algorithms: ['HS256'] });
  } catch (_error) {
    return next(new Error('Invalid or expired session.'));
  }
  try {
    if (await isRevoked(token)) return next(new Error('Session revoked.'));
    socket.data.sessionDigest = digest(token);
    const user = await User.findById(payload.sub).select('_id role status sessionVersion isVerified');
    if (!user || user.status !== 'active') return next(new Error('Account is unavailable.'));
    if ((payload.sv ?? 0) !== (user.sessionVersion ?? 0)) return next(new Error('Security settings changed. Sign in again.'));
    if (user.role === 'user' && user.isVerified !== true) return next(new Error('Email verification required.'));
    socket.data.user = user;
    socket.data.expiresAt = payload.exp * 1000;
    return next();
  } catch (error) {
    return next(error);
  }
});
io.on('connection', (socket) => {
  const expiryTimer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiresAt - Date.now()));
  socket.once('disconnect', () => clearTimeout(expiryTimer));
  socket.join(`session:${socket.data.sessionDigest}`);
  socket.join(`user:${socket.data.user._id}`);
  if (socket.data.user.role === 'admin') socket.join('admins');
});

if (process.env.ENABLE_API_DOCS === 'true') {
  const swagger = require('swagger-ui-express');
  app.use('/api/docs', helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:']}}}), swagger.serve, swagger.setup(require('./openapi.json'), {swaggerOptions:{persistAuthorization:false}}));
}
app.get('/api/openapi.json', (_req, res) => res.json(require('./openapi.json')));

app.get('/api/health', (_req, res) => {
  const ready = require('mongoose').connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
});

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/applications', require('./routes/applicationRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/assistant', require('./routes/assistantRoutes'));

const frontendDist = path.join(__dirname, 'frontend', 'dist');
if (fs.existsSync(frontendDist)) app.use(express.static(frontendDist));
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});
app.get('*', (_req, res) => {
  const indexFile = path.join(frontendDist, 'index.html');
  if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
  return res.status(404).json({ success: false, message: 'Frontend build not found. Run npm run build.' });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.name === 'MulterError') {
    return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE'
      ? 'Each document must be 5 MB or smaller.'
      : 'The uploaded documents do not meet the file limits.' });
  }
  if (error.message && error.message.startsWith('Documents must be')) {
    return res.status(400).json({ success: false, message: error.message });
  }
  if (error.name === 'VersionError') {
    return res.status(409).json({ success: false, message: 'Application changed during review. Refresh and retry.' });
  }
  if (error.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: 'Request validation failed.' });
  }
  if (error.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'A supplied identifier or value is invalid.' });
  }
  if (error.code === 11000) {
    return res.status(409).json({ success: false, message: 'A record with that unique value already exists.' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body is too large.' });
  }
  if (error.message === 'This origin is not allowed by the server.') {
    return res.status(403).json({ success: false, message: error.message });
  }
  const clientError = error.statusCode >= 400 && error.statusCode < 500;
  return res.status(clientError ? error.statusCode : 500).json({
    success: false,
    message: clientError ? error.message : 'An unexpected server error occurred.'
  });
});

const startServer = async () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to a random secret of at least 32 characters.');
  }
  await connectDB();
  const port = Number(process.env.PORT) || 5000;
  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, () => {
      httpServer.removeListener('error', reject);
      console.log(`WealthBridge API and Socket.IO listening on port ${port}.`);
      resolve();
    });
  });
};

if (require.main === module) {
  startServer().catch((error) => {
    console.error(`Server startup failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { app, httpServer, io, startServer , authRateLimiter };
