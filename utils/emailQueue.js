let queue;
function options(){const u=new URL(process.env.REDIS_URL);if(!['redis:','rediss:'].includes(u.protocol))throw Error('Invalid Redis URL');return {host:u.hostname,port:Number(u.port||6379),username:decodeURIComponent(u.username)||undefined,password:decodeURIComponent(u.password)||undefined,db:Number(u.pathname.slice(1)||0),...(u.protocol==='rediss:'?{tls:{}}:{})};}
async function enqueue(userId,notificationId){
 if(process.env.EMAIL_QUEUE_ENABLED!=='true')return require('./emailDelivery').sendUpdate(userId);
 if(!queue){const {Queue}=require('bullmq');queue=new Queue('wealthbridge-email',{connection:{...options(),maxRetriesPerRequest:1,enableOfflineQueue:false}});queue.on('error',()=>{});}
 await queue.add('account-update',{userId:String(userId)},{jobId:String(notificationId),attempts:3,backoff:{type:'exponential',delay:5000},removeOnComplete:1000,removeOnFail:1000});
}
module.exports={enqueue,options};
