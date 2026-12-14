const encoder=new TextEncoder();
const ascii=value=>/^[\x20-\x7e]*$/.test(value);
const base64=bytes=>{let out='';for(let i=0;i<bytes.length;i+=12288)out+=btoa(String.fromCharCode(...bytes.subarray(i,i+12288)));return out;};
const wrap=text=>text.replace(/.{1,76}/g,'$&\r\n');
export const word=value=>ascii(value)?value:'=?UTF-8?B?'+base64(encoder.encode(value))+'?=';
const address=(name,email)=>name?(ascii(name)?'"'+name.replace(/["\\]/g,'')+'"':word(name))+' <'+email+'>':email;

// Builds an RFC 5322 message with a text body and base64 attachments. attachments: [{name,type,content(base64)}].
export function buildMessage({from,fromName,to,cc=[],subject,text,attachments=[],messageId,date=new Date(),receipt=false}) {
  const boundary='=_daso_'+crypto.randomUUID().replaceAll('-','');
  const head=[
    'From: '+address(fromName,from),'To: '+to.join(', '),...(cc.length?['Cc: '+cc.join(', ')]:[]),
    'Subject: '+word(subject),'Date: '+date.toUTCString().replace('GMT','+0000'),'Message-ID: '+messageId,'Reply-To: '+from,...(receipt?['Disposition-Notification-To: '+from]:[]),'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="'+boundary+'"'
  ];
  const parts=['--'+boundary+'\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+wrap(base64(encoder.encode(text)))];
  for (const file of attachments) {
    const name=word(file.name).replace(/"/g,'');
    parts.push('--'+boundary+'\r\nContent-Type: '+file.type+'; name="'+name+'"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="'+name+'"\r\n\r\n'+wrap(file.content));
  }
  return encoder.encode(head.join('\r\n')+'\r\n\r\n'+parts.join('')+'--'+boundary+'--\r\n');
}
