'use strict';

// Bounded format checks before storage. Rendering stays in the sandboxed
// browser viewer. Never infer a format from the file extension.
function matchesReceipt(bytes,mime){
  const n=bytes.length;
  const tag=(offset,value)=>bytes.toString('latin1',offset,offset+value.length)===value;
  switch(mime){
    case 'image/png': {
      if(n<57||!tag(0,'\x89PNG\r\n\x1a\n')||!tag(12,'IHDR')||
         bytes.readUInt32BE(8)!==13||!bytes.readUInt32BE(16)||!bytes.readUInt32BE(20))return false;
      let image=false;
      for(let i=33;i<=n-12;){
        const size=bytes.readUInt32BE(i);
        if(size>n-i-12)return false;
        if(tag(i+4,'IDAT')&&size)image=true;
        if(tag(i+4,'IEND'))return image&&size===0;
        i+=12+size;
      }
      return false;
    }
    case 'image/jpeg':
      return n>16&&tag(0,'\xff\xd8\xff')&&bytes.includes(Buffer.from([255,218]))&&
        bytes.lastIndexOf(Buffer.from([255,217]))>4;
    case 'image/webp':
      return n>=30&&tag(0,'RIFF')&&bytes.readUInt32LE(4)===n-8&&tag(8,'WEBP')&&
        ['VP8 ','VP8L','VP8X'].some(t=>tag(12,t))&&bytes.readUInt32LE(16)<=n-20;
    case 'image/heic':
    case 'image/heif': {
      if(n<24||!tag(4,'ftyp'))return false;
      const end=bytes.readUInt32BE(0);
      if(end<16||end%4||end>n-8||end>4096)return false;
      for(let i=8;i<end;i+=4){
        if(i!==12&&['heic','heix','hevc','hevx','mif1','msf1'].includes(bytes.toString('latin1',i,i+4)))return true;
      }
      return false;
    }
    case 'application/pdf': {
      const tail=bytes.toString('latin1',Math.max(0,n-2048));
      return /^%PDF-[12]\.\d/.test(bytes.toString('latin1',0,8))&&
        /startxref\s+\d+\s+%%EOF[\s\0]*$/.test(tail);
    }
    default:return false;
  }
}
module.exports=matchesReceipt;
