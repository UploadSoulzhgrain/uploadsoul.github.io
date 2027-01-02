import {existsSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'

const source=resolve(process.argv[2]||'../数字重生故事.MOV')
const out=resolve('dist/home-film')
if(!existsSync(source))throw Error('Provide the approved public homepage clip as the sole input')
const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
  'stream=width,height:format=duration','-of','json',source]))
if(probe.streams[0].width!==1080 || probe.streams[0].height!==1830 || Math.abs(Number(probe.format.duration)-5.084)>.02)
  throw Error('Unexpected master. Check timing and letterbox before using this preset.')
mkdirSync(out,{recursive:true})
function encode(name,width,params){
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-i',source,'-map','0:v:0',
    '-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
    '-vf','crop=1080:1728:0:42,scale='+width+':'+width*8/5+':flags=lanczos,setsar=1',
    ...params,resolve(out,name)],{stdio:'inherit'})
}
for(const width of [540,900]){
  encode('meeting-'+width+'.mp4',width,['-c:v','libx264','-pix_fmt','yuv420p','-profile:v','high',
    '-threads','3','-crf',width===540?'23':'21','-preset','medium','-movflags','+faststart','-g','60'])
}
encode('meeting-cover.webp',540,['-frames:v','1','-c:v','libwebp','-quality','85'])
