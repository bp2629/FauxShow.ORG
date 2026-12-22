export function createPlaylistPlayer(audio,tracks,onChange=()=>{}){
 let index=0,attempt=0,error='';
 const state=()=>({index,title:tracks[index]?.title||'',paused:audio.paused,error});
 const emit=()=>onChange(state());
 const load=()=>{audio.src=tracks[index].url;audio.load();error='';};
 async function play(){const token=++attempt;error='';try{await audio.play();if(token!==attempt)return;emit();}catch(e){if(token!==attempt||e.name==='AbortError')return;error=e.name==='NotAllowedError'?'blocked':'unavailable';emit();}}
 function pause(){attempt++;audio.pause();emit();}
 function skip(delta){attempt++;index=(index+delta+tracks.length)%tracks.length;load();return play();}
 if(!tracks.length)throw Error('The music playlist is empty.');
 audio.preload='metadata';audio.volume=0.5;
 audio.addEventListener('play',()=>{error='';emit();});audio.addEventListener('pause',emit);
 audio.addEventListener('ended',()=>skip(1));
 audio.addEventListener('error',()=>{error='unavailable';emit();});
 load();return {state,play,pause,next:()=>skip(1),previous:()=>skip(-1),toggle:()=>audio.paused?play():pause()};
}
