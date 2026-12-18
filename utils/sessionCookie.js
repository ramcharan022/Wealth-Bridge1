const name='wealthbridge_session';
function readCookie(header=''){
 const entry=header.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));
 return entry ? entry.slice(name.length+1) : '';
}
const options=()=>({httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/'});
function setSession(res,token){res.cookie(name,token,{...options(),maxAge:12*60*60*1000});}
function clearSession(res){res.clearCookie(name,options());}
function csrfGuard(req,res,next){
 if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
 if(req.get('X-WealthBridge-Request')==='1')return next();
 return res.status(403).json({success:false,message:'Missing request verification header.'});
}
module.exports={readCookie,setSession,clearSession,csrfGuard};
