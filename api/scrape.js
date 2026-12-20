import * as cheerio from 'cheerio';
import https from 'node:https';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';

function usernameFrom(input) {
  const s=String(input||'').trim();
  const m=s.match(/(?:https?:\\/\\/)?(?:www\\.)?(?:t\\.me|telegram\\.me)\\/(?:s\\/)?([A-Za-z0-9_]{5,})/i)||s.match(/^@?([A-Za-z0-9_]{5,})$/);
  if(!m) throw new Error('Укажите публичную ссылку https://t.me/channel или @username.');
  return m[1];
}
function countOf(v){
  const s=String(v||'').toLowerCase().replace(/\\s/g,'').replace(',','.');
  const n=Number.parseFloat(s);if(!Number.isFinite(n))return 0;
  if(s.includes('k')||s.includes('тыс'))return Math.round(n*1e3);
  if(s.includes('m')||s.includes('млн'))return Math.round(n*1e6);
  return Math.round(n);
}
function proxyAgent(url){
  if(!url)return undefined;
  if(/^socks[45]?:\\/\\//i.test(url))return new SocksProxyAgent(url);
  if(/^https?:\\/\\//i.test(url))return new HttpsProxyAgent(url);
  throw new Error('TG_PROXY_URL должен начинаться с http://, https://, socks4:// или socks5://.');
}
function getHtml(url,agent){
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{agent,timeout:18000,headers:{'User-Agent':'Mozilla/5.0 (compatible; TG-Scraper/1.1)','Accept':'text/html'}},res=>{
      if(res.statusCode<200||res.statusCode>=300){res.resume();reject(new Error('Telegram вернул HTTP '+res.statusCode+'. Канал может быть закрытым или недоступным.'));return;}
      let body='';res.setEncoding('utf8');
      res.on('data',chunk=>{body+=chunk;if(body.length>5_000_000)req.destroy(new Error('Страница слишком большая.'));});
      res.on('end',()=>resolve(body));res.on('error',reject);
    });
    req.on('timeout',()=>req.destroy(new Error('Истекло время ожидания Telegram.')));req.on('error',reject);
  });
}
export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  try{
    const body=typeof req.body==='string'?JSON.parse(req.body):(req.body||{});
    const username=usernameFrom(body.channel);
    const minSubscribers=Math.max(0,Number(body.minSubscribers)||0);
    const minViews=Math.max(0,Number(body.minViews)||0);
    const limit=Math.min(40,Math.max(1,Number(body.maxPosts)||20));
    const requireComments=Boolean(body.requireComments);
    const latestAfter=body.latestAfter?new Date(body.latestAfter+'T00:00:00Z'):null;
    if(latestAfter&&Number.isNaN(latestAfter.getTime()))throw new Error('Некорректная дата последней публикации.');
    const excluded=new Set(String(body.exclude||'').split(/[\\s,;]+/).map(x=>x.replace(/^@/,'').toLowerCase()).filter(Boolean));
    if(excluded.has(username.toLowerCase()))throw new Error('Исходный канал находится в списке исключений.');
    const html=await getHtml('https://t.me/s/'+encodeURIComponent(username),proxyAgent(process.env.TG_PROXY_URL||''));
    const $=cheerio.load(html);
    const title=$('.tgme_channel_info_header_title').text().trim()||username;
    const description=$('.tgme_channel_info_description').text().trim();
    const subText=$('.tgme_channel_info_counter').filter((_,el)=>/subscriber|участник|подписчик/i.test($(el).text())).first().find('.counter_value').text().trim();
    const subscribers=countOf(subText),posts=[],found=new Map();let commentsAvailable=false;
    $('.tgme_widget_message').each((_,el)=>{
      if(posts.length>=limit)return;
      const node=$(el),text=node.find('.tgme_widget_message_text').text().trim();
      const views=countOf(node.find('.tgme_widget_message_views').text().trim());
      const date=node.find('time').attr('datetime')||'';
      const postId=node.attr('data-post')||'';
      const postUrl=postId?'https://t.me/'+postId:'';
      const commentLink=node.find('a.tgme_widget_message_comments, a[href*="/comment"]').first().attr('href')||'';
      const hasComments=Boolean(commentLink);if(hasComments)commentsAvailable=true;
      const names=new Set();
      node.find('a[href]').each((__,a)=>{
        const href=$(a).attr('href')||'';
        const match=href.match(/(?:https?:\\/\\/)?(?:www\\.)?t\\.me\\/([A-Za-z0-9_]{5,})/i);
        if(match&&!['share','addstickers','joinchat'].includes(match[1].toLowerCase())&&match[1].toLowerCase()!==username.toLowerCase()&&!excluded.has(match[1].toLowerCase()))names.add(match[1]);
      });
      for(const name of names)found.set(name.toLowerCase(),{username:name,url:'https://t.me/'+name,source:postUrl||'Текст публикации'});
      if(text||views)posts.push({text:text.slice(0,1000),views,date,url:postUrl,commentsUrl:commentLink||null,hasComments});
    });
    const avgViews=posts.length?Math.round(posts.reduce((a,p)=>a+p.views,0)/posts.length):0;
    const newest=posts.map(p=>p.date).filter(Boolean).sort().at(-1)||'';
    const latestPass=!latestAfter||Boolean(newest&&new Date(newest)>=latestAfter);
    const commentsPass=!requireComments||commentsAvailable;
    const passesFilters=subscribers>=minSubscribers&&avgViews>=minViews&&latestPass&&commentsPass;
    return res.status(200).json({ok:true,source:{username,title,url:'https://t.me/'+username,description,subscribers,avgViews,postsScanned:posts.length,newestPost:newest,commentsAvailable,passesFilters},discovered:[...found.values()],posts,note:'Собраны только публично отображаемые данные канала и ссылки на публичные каналы, встречающиеся в публикациях. Не производится перебор участников, извлечение личных контактов или отправка тестовых комментариев. Это анализ одного указанного канала, а не каталог TGStat.'});
  }catch(error){return res.status(400).json({error:error.message||'Не удалось выполнить поиск.'});}
}