const failure=message=>Object.assign(new Error(message),{userMessage:message});
const rejected=message=>Object.assign(failure(message),{rejected:true});
const b64=text=>btoa(String.fromCharCode(...new TextEncoder().encode(text)));

async function reply(io) {
  let text='';
  for (;;) {
    const line=await io.line();
    text+=line+'\n';
    if (!/^\d{3}-/.test(line)) return {code:Number(line.slice(0,3)),text};
  }
}
async function command(io,line,expect) {
  await io.write(line+'\r\n');
  const result=await reply(io);
  if (!expect.includes(result.code)) throw rejected('Der Mailserver hat den Versand abgelehnt ('+result.text.trim().slice(0,160)+').');
  return result;
}

async function login(io,{security,user,password,hostname}) {
  const greeting=await reply(io);
  if (greeting.code!==220) throw failure('Der Mailserver ist nicht erreichbar ('+greeting.text.trim().slice(0,120)+').');
  let hello=await command(io,'EHLO '+hostname,[250]);
  if (security==='starttls') {
    await command(io,'STARTTLS',[220]);
    await io.startTls();
    hello=await command(io,'EHLO '+hostname,[250]);
  }
  const denied=()=>{throw failure('Anmeldung am SMTP-Server fehlgeschlagen. Bitte Benutzer und Passwort prüfen.');};
  if (/AUTH[ =].*PLAIN/i.test(hello.text)||!/AUTH/i.test(hello.text)) await command(io,'AUTH PLAIN '+b64('\0'+user+'\0'+password),[235]).catch(denied);
  else {
    await command(io,'AUTH LOGIN',[334]);await command(io,b64(user),[334]);
    await command(io,b64(password),[235]).catch(denied);
  }
  return hello.text;
}

export async function checkSmtp(io,options) {
  try {await login(io,{hostname:'daso.local',...options});await io.write('QUIT\r\n').catch(()=>{});} finally {io.close();}
}

// Sends one prepared message. submitted() runs once before the message body goes out.
export async function sendSmtp(io,{security,user,password,sender,recipients,message,receipt=false,hostname='daso.local'},submitted=()=>{}) {
  try {
    const hello=await login(io,{security,user,password,hostname});
    // delivery confirmation, where the server offers it
    const notify=receipt&&/^250[ -]DSN\b/im.test(hello)?' NOTIFY=SUCCESS,FAILURE':'';
    await command(io,'MAIL FROM:<'+sender+'>',[250]);
    for (const to of recipients) await command(io,'RCPT TO:<'+to+'>'+notify,[250,251]);
    await command(io,'DATA',[354]);
    const body=new TextDecoder('latin1').decode(message).replace(/\r\n\./g,'\r\n..').replace(/^\./,'..');
    await submitted();
    await io.write(Uint8Array.from(body,ch=>ch.charCodeAt(0)));
    await command(io,'\r\n.',[250]);
    await io.write('QUIT\r\n').catch(()=>{});
  } finally {io.close();}
}
