require('dotenv').config();
const {Worker}=require('bullmq');
const {options}=require('../utils/emailQueue');
const connectDB=require('../config/db');
async function main(){
 if(process.env.EMAIL_ENABLED!=='true'||process.env.EMAIL_QUEUE_ENABLED!=='true')throw Error('Enable email and queue first');
 await connectDB();
 const worker=new Worker('wealthbridge-email',job=>require('../utils/emailDelivery').sendUpdate(job.data.userId),{connection:{...options(),maxRetriesPerRequest:null},concurrency:2});
 worker.on('failed',()=>console.error('Email job failed'));
 worker.on('error',()=>console.error('Email worker connection error'));
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await worker.close();await require('mongoose').disconnect();process.exit(0)});
}
main().catch(()=>{console.error('Email worker startup failed');process.exit(1)});
