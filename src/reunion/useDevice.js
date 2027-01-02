import {useMemo,useEffect} from 'react'
import {createDevice} from '../engine/device.js'

export function useDevice(scope){
  const runtime=useMemo(()=>createDevice(),[scope])
  useEffect(()=>()=>runtime.dispose(),[runtime])
  return runtime
}
