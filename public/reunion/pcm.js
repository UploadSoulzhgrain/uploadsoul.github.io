class ReunionPCM extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame=new Float32Array(1024)
    this.index=0
  }
  process(inputs) {
    const channel=inputs[0][0]
    if(channel)for(const sample of channel) {
      this.frame[this.index++]=sample
      if(this.index===1024){
        this.port.postMessage(this.frame,[this.frame.buffer])
        this.frame=new Float32Array(1024)
        this.index=0
      }
    }
    return true
  }
}
registerProcessor('reunion-pcm',ReunionPCM)
