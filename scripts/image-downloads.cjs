'use strict';
const url='https://github.com/buildneststudio/Centlet/pkgs/container/centlet';

// Only the digits from GitHub enter the SVG. A failed fetch or changed page
// layout must leave the previously published badge intact.
function totalDownloads(html){
  const match=html.match(/>\s*Total downloads\s*<\/span>\s*<h3\b[^>]*\btitle="([\d,]+)"/i);
  if(!match||!/^([1-9]\d*|[1-9]\d{0,2}(,\d{3})+)$/.test(match[1]))
    throw Error('Could not read the GitHub package download count.');
  const count=Number(match[1].replaceAll(',',''));
  if(!Number.isSafeInteger(count))throw Error('Invalid download count.');
  return count;
}

function badge(count){
  const value=count.toLocaleString('en-US');
  const left=126,right=12+7*value.length,width=left+right;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="image downloads: ${value}">
  <title>image downloads: ${value}</title>
  <linearGradient id="shade" x2="0" y2="100%"><stop stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
  <clipPath id="round"><rect width="${width}" height="20" rx="3"/></clipPath>
  <g clip-path="url(#round)">
    <path fill="#555" d="M0 0h${left}v20H0z"/>
    <path fill="#0969c3" d="M${left} 0h${right}v20h-${right}z"/>
    <rect width="${width}" height="20" fill="url(#shade)"/>
  </g>
  <path d="M12 4v8m-3.5-3.5L12 12l3.5-3.5M6 12v3.5h12V12" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  <g fill="white" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">
    <text x="73" y="14">image downloads</text>
    <text x="${left+right/2}" y="14">${value}</text>
  </g>
</svg>\n`;
}

async function main(){
  const response=await fetch(url,{signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw Error('GitHub Packages returned HTTP '+response.status);
  process.stdout.write(badge(totalDownloads(await response.text())));
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={totalDownloads,badge};
