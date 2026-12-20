import {createCanvas,Path2D} from '@napi-rs/canvas';
import {setPath2D} from '../src/library.mjs';
import {fromScript} from '../preview/scenes.mjs';
import {prepareScene,renderFrame} from '../src/renderer.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {getTheme} from '../src/theme.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
import {wideStage} from './stage.mjs';
import {templates} from './templates.mjs';
setPath2D(Path2D);globalThis.Path2D=Path2D;
export function posters(dest){
 mkdirSync(dest,{recursive:true});
 const covers={phone:1,recall:2,bus:1,key:2,bounce:2,bag:2,rain:1,desk:1,coffee:2,door:2,practice:0,tomorrow:3,wheel:1,growth:3};
 for(const template of templates){
  const b=normalizeStoryboard(fromScript(template.lines.join('\n')));
  const scene=b.scenes[covers[template.id]||0];
  const c=createCanvas(768,432),ctx=c.getContext('2d');ctx.scale(.4,.4);
  renderFrame(ctx,prepareScene({...scene,text:null},3),b.characters,1.6,getTheme('color'),48,{stage:wideStage});
  writeFileSync(dest+'/'+template.id+'.webp',c.toBuffer('image/webp',91));
 }
}
