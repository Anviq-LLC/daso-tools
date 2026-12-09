const failure=message=>Object.assign(new Error(message),{userMessage:message});
const quote=value=>{
  if (/[\r\n]/.test(value)) throw failure('Ungültige Zeichen im Postfach-Zugang.');
  return '"'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
};
const utf16be=text=>{let out='';for(const ch of text){const c=ch.codePointAt(0);const units=c>0xffff?[0xd800+((c-0x10000)>>10),0xdc00+((c-0x10000)&0x3ff)]:[c];for(const u of units)out+=String.fromCharCode(u>>8,u&255);}return out;};
// Modified UTF-7 for mailbox names (RFC 3501).
export function mailboxName(name) {
  const text=name.replace(/&/g,'&-').replace(/[^\x20-\x7e]+/g,run=>'&'+btoa(utf16be(run)).replace(/=+$/,'').replace(/\//g,',')+'-');
  return quote(text);
}

export async function openImap(io,{security,user,password}) {
  let counter=0;
  const greeting=await io.line();
  if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw failure('Der IMAP-Server ist nicht erreichbar.');
  // Reads untagged responses until the tagged answer. Literals are returned separately and marked by \u0001 in the text.
  const collect=async tag=>{
    const untagged=[];
    for (;;) {
      let text=await io.line();const literals=[];
      for (let match;(match=/\{(\d+)\}$/.exec(text));) {
        literals.push(await io.bytes(Number(match[1])));
        text+='\u0001'+await io.line();
      }
      if (text.startsWith(tag+' ')) {
        const [,status,rest]=/^\S+ (OK|NO|BAD) ?(.*)$/i.exec(text)||[];
        return {ok:status?.toUpperCase()==='OK',text:rest??text,untagged};
      }
      untagged.push({text,literals});
    }
  };
  const run=async text=>{const tag='A'+(++counter);await io.write(tag+' '+text+'\r\n');return collect(tag);};
  const need=(result,message)=>{if(!result.ok)throw failure(message);return result;};

  if (security==='starttls') {
    need(await run('STARTTLS'),'Der IMAP-Server unterstützt keine verschlüsselte Verbindung (STARTTLS).');
    await io.startTls();
  }
  need(await run('LOGIN '+quote(user)+' '+quote(password)),'Anmeldung am IMAP-Server fehlgeschlagen. Bitte Benutzer und Passwort prüfen.');

  const client={
    async separator() {
      const result=need(await run('LIST "" ""'),'Die Ordnerliste konnte nicht gelesen werden.');
      for (const row of result.untagged) {const match=/^\* LIST \([^)]*\) (?:"(\\.|[^"])"|NIL)/i.exec(row.text);if(match)return (match[1]??'/').replace(/^\\/,'');}
      throw failure('Der IMAP-Server lieferte kein gültiges Trennzeichen für Unterordner.');
    },
    async exists(name) {
      const result=await run('LIST "" '+mailboxName(name));
      return result.ok&&result.untagged.some(row=>/^\* LIST/i.test(row.text)&&!/^\* LIST \([^)]*\\Noselect/i.test(row.text));
    },
    async ensure(name) {
      if (await client.exists(name)) return;
      const created=await run('CREATE '+mailboxName(name));
      if (!created.ok&&!(await client.exists(name))) throw failure('Der Projektordner konnte nicht angelegt werden. Bitte die Ordnerrechte prüfen.');
    },
    async select(name,readonly=true) {
      const result=need(await run((readonly?'EXAMINE ':'SELECT ')+mailboxName(name)),'Der Ordner "'+name+'" wurde im Postfach nicht gefunden.');
      const line=result.untagged.find(row=>/UIDVALIDITY/i.test(row.text));
      return {uidValidity:/UIDVALIDITY (\d+)/i.exec(line?.text??'')?.[1]??''};
    },
    async search(criteria) {
      const result=need(await run('UID SEARCH '+criteria),'Das Postfach konnte nicht durchsucht werden.');
      const row=result.untagged.find(item=>/^\* SEARCH/i.test(item.text));
      return row?row.text.slice(8).trim().split(/\s+/).filter(Boolean).map(Number):[];
    },
    async fetch(uid,limit=16_000_000) {
      const result=need(await run('UID FETCH '+uid+' (BODY.PEEK[]<0.'+limit+'>)'),'Eine Nachricht konnte nicht gelesen werden.');
      return result.untagged.find(row=>row.literals.length)?.literals[0]??null;
    },
    async copy(uid,name) {need(await run('UID COPY '+uid+' '+mailboxName(name)),'Die Nachricht konnte nicht in den Projektordner kopiert werden.');},
    async append(name,bytes,flags='\\Seen') {
      const tag='A'+(++counter);
      await io.write(tag+' APPEND '+mailboxName(name)+' ('+flags+') {'+bytes.length+'}\r\n');
      const first=await io.line();
      if (!first.startsWith('+')) throw failure('Die Versandkopie konnte nicht im Projektordner gespeichert werden.');
      await io.write(bytes);await io.write('\r\n');
      need(await collect(tag),'Die Versandkopie konnte nicht im Projektordner gespeichert werden.');
    },
    async logout() {try{await run('LOGOUT');}catch{}io.close();},
    close:()=>io.close()
  };
  return client;
}
