// Never cache a silent voice as a good take. Leave verified stock takes
// intact. The in-browser synthesizer often yields quieter replacement lines.
export function audible(samples){
  let voiced=0;
  for(const sample of samples){
    if(!Number.isFinite(sample))return false;
    if(Math.abs(sample)>.01)voiced++;
  }
  return voiced>=240;
}

export function levelReplacement(samples){
  if(!audible(samples))throw Error('Silent voice clip');
  let energy=0,peak=0;
  for(const sample of samples){
    energy+=sample*sample;
    peak=Math.max(peak,Math.abs(sample));
  }
  // About -20 dBFS RMS. Limit gain to 5 dB and leave room for effects.
  const gain=Math.min(1.78,.82/peak,.10/Math.sqrt(energy/samples.length));
  for(let i=0;i<samples.length;i++)samples[i]*=gain;
}
