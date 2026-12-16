// Single active synthesis at a time. Keep WASM inference off the editor's main thread.
import { KokoroTTS } from './kokoro.web.js';
let tts;
self.onmessage=async ({data:{id,text,voice}})=>{
  try{
    if(!tts)tts=await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{
      dtype:'q8',device:'wasm',
      progress_callback(p){
        if(p.status==='progress' && p.total)self.postMessage({id,progress:Math.floor(100*p.loaded/p.total)});
      }
    });
    const result=await tts.generate(text,{voice});
    const audio=new Float32Array(result.audio);
    if(!audio.length || !audio.some(x=>Math.abs(x)>.0001))throw Error('Silent voice');
    self.postMessage({id,audio,sampling_rate:result.sampling_rate},[audio.buffer]);
  }catch(error){
    self.postMessage({id,error:String(error.message||error).slice(0,250)});
  }
};
