// Optional short-lived cache for public catalog data only.
let client, connecting;
async function connection(){
 if(!process.env.REDIS_URL)return null;
 if(!connecting){connecting=(async()=>{client=require('redis').createClient({url:process.env.REDIS_URL,disableOfflineQueue:true,socket:{connectTimeout:1500,reconnectStrategy:false}});client.on('error',()=>{});await client.connect();return client;})().catch(()=>null);}
 return connecting;
}
async function read(key){try{const c=await connection();return c?JSON.parse(await c.get('wealthbridge:catalog:'+key)):null;}catch{return null;}}
async function write(key,data){try{const c=await connection();if(c)await c.set('wealthbridge:catalog:'+key,JSON.stringify(data),{EX:30});}catch{}}
async function invalidate(category){try{const c=await connection();if(c)await c.del('wealthbridge:catalog:'+category);}catch{}}
module.exports={read,write,invalidate};
