import {createCanvas,loadImage} from '@napi-rs/canvas';
import {readFileSync,writeFileSync} from 'node:fs';

// Keep browser, bookmark and phone icons tied to the same original vector.
export async function brandFiles(root){
  const svg=readFileSync(root+'logo.svg','utf8');
  const frames=[];
  for(const size of [16,32,48,180]){
    const logo=await loadImage(Buffer.from(svg.replace('<svg ',`<svg width="${size}" height="${size}" `)));
    const canvas=createCanvas(size,size),ctx=canvas.getContext('2d');
    ctx.fillStyle='#ffda42';
    ctx.beginPath();ctx.roundRect(0,0,size,size,size===180?0:size*.23);ctx.fill();
    ctx.drawImage(logo,0,0,size,size);
    const png=canvas.toBuffer('image/png');
    if(size===180)writeFileSync(root+'apple-touch-icon.png',png);
    else{
      frames.push({size,png});
      if(size!==48)writeFileSync(root+'favicon-'+size+'.png',png);
    }
  }
  const head=Buffer.alloc(6+16*frames.length);
  head.writeUInt16LE(1,2);head.writeUInt16LE(frames.length,4);
  let offset=head.length;
  frames.forEach(({size,png},n)=>{
    const i=6+16*n;
    head[i]=head[i+1]=size;
    head.writeUInt16LE(1,i+4);head.writeUInt16LE(32,i+6);
    head.writeUInt32LE(png.length,i+8);head.writeUInt32LE(offset,i+12);
    offset+=png.length;
  });
  writeFileSync(root+'favicon.ico',Buffer.concat([head,...frames.map(f=>f.png)]));
}
