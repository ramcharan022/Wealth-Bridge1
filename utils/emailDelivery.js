// Optional SMTP delivery. No sensitive application details are included.
async function sendUpdate(userId){
 if(process.env.EMAIL_ENABLED!=='true')return;
 const {User}=require('../models');
 const user=await User.findById(userId).select('email status');
 if(!user||user.status!=='active')return;
 const port=Number(process.env.SMTP_PORT||587);
 const transport=require('nodemailer').createTransport({host:process.env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000});
 await transport.sendMail({from:process.env.SMTP_FROM,to:user.email,subject:'WealthBridge account update',text:'You have a new update. Sign in to WealthBridge using your usual address to view it.'});
}
module.exports={sendUpdate};
