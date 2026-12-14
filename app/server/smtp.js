'use strict';
// Only these fields are consumed. Never echo submitted values in startup errors.
function deliveryConfig(fields=process.env){
  const {SMTP_HOST,SMTP_USER,SMTP_PASSWORD,SMTP_PORT,SMTP_FROM,
    TELEGRAM_ACCOUNT_EMAIL,TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID}=fields;
  let mail=null,telegram=null;
  if(SMTP_HOST||SMTP_USER||SMTP_PASSWORD||SMTP_FROM){
    mail={mode:'smtp',host:SMTP_HOST,port:Number(SMTP_PORT||465),user:SMTP_USER,password:SMTP_PASSWORD,from:SMTP_FROM||SMTP_USER};
    if(!smtpConfigured(mail)||!/^[a-z0-9.-]+$/i.test(mail.host)||!/^[^@\s<>]+@[^@\s<>]+$/.test(mail.from)||
       /[\r\n]/.test(mail.user+mail.password))
      throw Error('Check SMTP_HOST, SMTP_PORT (465 or 587), SMTP_USER, SMTP_PASSWORD and the sender email in .env.');
  }
  if(TELEGRAM_ACCOUNT_EMAIL||TELEGRAM_BOT_TOKEN||TELEGRAM_CHAT_ID){
    if(!/^[^@\s]+@[^@\s]+$/.test(TELEGRAM_ACCOUNT_EMAIL||'')||
       !/^[0-9]{5,15}:[A-Za-z0-9_-]{30,120}$/.test(TELEGRAM_BOT_TOKEN||'')||
       !/^[1-9][0-9]{0,17}$/.test(TELEGRAM_CHAT_ID||''))throw Error('Set all three Telegram fields in .env or leave them all empty.');
    telegram={email:TELEGRAM_ACCOUNT_EMAIL.toLowerCase(),token:TELEGRAM_BOT_TOKEN,chat:TELEGRAM_CHAT_ID};
  }
  return {mail,telegram};
}

function telegramFor(settings,email){
  return settings.mail && settings.telegram?.email===email ? settings.telegram : null;
}

function smtpConfigured(c){
  return c.mode==='smtp' && [465,587].includes(c.port) &&
    [c.host,c.user,c.password,c.from].every(value=>typeof value==='string'&&!!value.trim());
}

// Server setup and the reminder worker use the same TLS and login settings.
function transport(config){
  if(!smtpConfigured(config))throw Error('Incomplete SMTP settings.');
  return require('nodemailer').createTransport({
    host:config.host,port:config.port,secure:config.port===465,requireTLS:true,
    tls:{minVersion:'TLSv1.2'},auth:{user:config.user,pass:config.password},
    connectionTimeout:8000,greetingTimeout:6000,socketTimeout:10000,
    disableFileAccess:true,disableUrlAccess:true
  });
}
module.exports={smtpConfigured,transport,deliveryConfig,telegramFor};
