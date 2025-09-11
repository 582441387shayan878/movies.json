import JSZip from 'jszip';

const BOT_TOKEN = '8349635774:AAEuvRQPplDJ7HhTsvBEwRx2OBSvcaQVXOc';
const TELEGRAM_API = `https://api.telegram.org/bot${BOT_TOKEN}`;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const STATE = new Map();

async function sendMessage(chatId, text) {
  await fetch(`${TELEGRAM_API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode:'HTML' })
  });
}

function extractFeaturesFromText(text) {
  const features = {};
  const regex = /([a-zA-Z0-9_]+)\s*[:=]\s*(\d{1,3})/g;
  let m;
  while((m = regex.exec(text))!==null) features[m[1]] = parseInt(m[2],10);
  return features;
}

async function buildZip(features) {
  const zip = new JSZip();
  const content = Object.entries(features).map(([k,v])=>`${k}: ${v}`).join('\n');
  zip.file('features.txt', content);
  return zip.generateAsync({ type: "uint8array" });
}

async function handleFileMessage(chatId, fileId, filename) {
  const fileResp = await fetch(`${TELEGRAM_API}/getFile?file_id=${fileId}`).then(r=>r.json());
  const fileUrl = `https://api.telegram.org/file/bot${BOT_TOKEN}/${fileResp.result.file_path}`;
  const buffer = await fetch(fileUrl).then(r=>r.arrayBuffer());

  if(buffer.byteLength > MAX_FILE_SIZE) return sendMessage(chatId, "❌ حجم فایل خیلی بزرگ است.");
  if(!filename.endsWith('.zip') && !filename.endsWith('.txt')) return sendMessage(chatId, "❌ فقط ZIP یا TXT پذیرفته می‌شود.");

  const zip = new JSZip();
  await zip.loadAsync(buffer);
  const features = {};
  for(const [name, file] of Object.entries(zip.files)) {
    if(!file.dir) {
      const text = await file.async('string');
      Object.assign(features, extractFeaturesFromText(text));
    }
  }

  STATE.set(chatId, { features, filename, zipBuffer: buffer });
  return sendMessage(chatId, `✅ فایل دریافت شد و پردازش شد.\nویژگی‌ها:\n${Object.entries(features).map(([k,v])=>`${k}: ${v}`).join('\n')}\n\nمی‌توانی ویژگی‌ها را با 'set نام_ویژگی مقدار' تغییر دهی یا 'get zip' فایل نهایی را دریافت کنی.`);
}

async function handleUpdate(update) {
  if(update.message) {
    const chatId = update.message.chat.id;

    if(update.message.text) {
      const txt = update.message.text.trim().toLowerCase();
      const st = STATE.get(chatId);

      if(txt.includes('سلام')) return sendMessage(chatId, "سلام! من ربات هوش مصنوعی و فایل منیجر تو هستم 🤖 فایل ZIP یا TXT بفرست.");
      if(!st) return sendMessage(chatId, "منتظر فایل ZIP یا TXT هستم. می‌توانی با من چت کنی یا فایل بفرستی.");

      const editMatch = txt.match(/set (\w+)\s+(\d{1,3})/i);
      if(editMatch) {
        const [_, key, val] = editMatch;
        st.features[key] = Math.min(100, Math.max(0, parseInt(val)));
        return sendMessage(chatId, `✔️ مقدار "${key}" به ${val} تغییر یافت.`);
      }

      if(txt === 'get zip') {
        const zipData = await buildZip(st.features);
        const formData = new FormData();
        formData.append('chat_id', chatId);
        formData.append('document', new Blob([zipData], { type: 'application/zip' }), 'edited.zip');
        await fetch(`${TELEGRAM_API}/sendDocument`, { method: 'POST', body: formData });
        return sendMessage(chatId, "📦 فایل ZIP نهایی ارسال شد!");
      }

      return sendMessage(chatId, generateAIResponse(txt, st.features));
    }

    if(update.message.document) {
      const fileId = update.message.document.file_id;
      const filename = update.message.document.file_name;
      return handleFileMessage(chatId, fileId, filename);
    }
  }
}

function generateAIResponse(userText, features) {
  const greetings = ["سلام!", "درود!", "چطوری؟"];
  const generic = ["جالبه! ادامه بده...", "می‌توانی کمی بیشتر توضیح بدهی؟", "من اینجا هستم تا کمک کنم."];
  const fText = features ? Object.entries(features).map(([k,v])=>`${k}: ${v}`).join(', ') : "";
  if(userText.includes("وضعیت")) return `ویژگی‌ها فعلی: ${fText}`;
  if(userText.includes("چی کار میکنی")) return "من در حال پردازش فایل‌ها و چت با تو هستم 🤖";
  return greetings[Math.floor(Math.random()*greetings.length)] + " " + generic[Math.floor(Math.random()*generic.length)];
}

addEventListener('fetch', event => {
  event.respondWith(handleRequest(event.request));
});

async function handleRequest(request) {
  if(request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  try {
    const update = await request.json();
    await handleUpdate(update);
    return new Response('OK', { status: 200 });
  } catch(e) {
    return new Response('Error: '+e.message, { status: 500 });
  }
}