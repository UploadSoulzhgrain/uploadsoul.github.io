import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {saveVerified,retainVerified} from '../cloud/rollover.mjs'
test('rolling release carries the verified entry and worker only, with no recursive accumulation',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'soul-release-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=join(dir,'pin.json'),a=join(dir,'first'),b=join(dir,'second')
  await mkdir(join(a,'assets'),{recursive:true})
  await writeFile(join(a,'index.html'),'<script src="/studio/assets/index-12345678.js"></script>')
  const code='new Worker("/studio/assets/device.worker-22334455.js")'
  for(const [name,data] of Object.entries({'index-12345678.js':code,'device.worker-22334455.js':'ok','index-00000000.js':'older','.env':'private'}))
    await writeFile(join(a,'assets',name),data)
  assert.equal(await saveVerified(a,file),2)
  assert.equal(await retainVerified(b,true,file),2)
  assert.equal(await retainVerified(b,true,file),0)
  assert.equal((await readdir(join(b,'assets'))).length,2)
  assert.equal(await readFile(join(b,'assets/index-12345678.js'),'utf8'),code)
  await writeFile(file,JSON.stringify([['../bad.js','bad']]))
  await assert.rejects(retainVerified(b,true,file))
})
