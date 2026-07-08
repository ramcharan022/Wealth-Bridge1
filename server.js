const express = require('express');
const cors = require('cors');
const path = require('path');
const connectDB = require('./config/db');
require('dotenv').config();

// Initialize app
const app = express();

// Middlewares
app.use(cors());
app.use(express.json());

// Serve static uploaded documents
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Disable caching for API routes to prevent browsers from showing stale data after updates
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

// API Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/applications', require('./routes/applicationRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));

// Serve frontend in production-style co-location
app.use(express.static(path.join(__dirname, '../frontend')));

// Fallback to index.html for frontend SPA router if needed
app.get('*', (req, res, next) => {
  // If it's a request for an API, return 404
  if (req.url.startsWith('/api')) {
    return res.status(404).json({ success: false, message: 'API Endpoint not found' });
  }
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Server Error'
  });
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  const server = app.listen(PORT, () => {
    console.log(`Server running on port ${PORT} (DB: ${process.env.MOCK_DB === 'true' ? 'Mock JSON' : 'MongoDB'})`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other process or set PORT in .env`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });
};

startServer();
