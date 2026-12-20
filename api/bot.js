const API='https://api.telegram.org/bot';
export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).json({ok:false,error:'Method not allowed'});
  const token=process.env.TELEGRAM_BOT_TOKEN;
  const secret=process.env.TG_WEBHOOK_SECRET;
  const appUrl=process.env.MINI_APP_URL;
  if(!token||!appUrl)return res.status(503).json({ok:false,error:'Set TELEGRAM_BOT_TOKEN and MINI_APP_URL environment variables.'});
  if(secret&&req.headers['x-telegram-bot-api-secret-token']!==secret)return res.status(401).json({ok:false});
  try{
    const update=typeof req.body==='string'?JSON.parse(req.body):(req.body||{});
    const msg=update.message;
    if(!msg?.chat?.id)return res.status(200).json({ok:true});
    const text=String(msg.text||'');
    if(text.startsWith('/start')||text.startsWith('/app')){
      const payload={chat_id:msg.chat.id,text:'Guala — поиск связанных публичных Telegram-каналов. Открой Mini App, чтобы начать анализ.',reply_markup:{inline_keyboard:[[{text:'Открыть Guala',web_app:{url:appUrl}}]]}};
      const response=await fetch(API+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
      if(!response.ok)throw new Error('Telegram Bot API error: '+response.status);
    }else if(text.startsWith('/help')){
      await fetch(API+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text:'Команды:\n/start — открыть Guala\n/app — открыть Mini App\n/help — помощь'})});
    }
    return res.status(200).json({ok:true});
  }catch(error){return res.status(200).json({ok:false,error:error.message});}
}