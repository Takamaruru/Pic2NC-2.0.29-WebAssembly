import { useEffect, useRef, type ComponentProps } from 'react'
import { drawGray, type GrayImage } from './pic2nc'

/** GrayImage をそのまま表示する canvas */
export default function GrayCanvas({ image, ...props }: { image: GrayImage } & ComponentProps<'canvas'>) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (ref.current) drawGray(ref.current, image)
  }, [image])

  return <canvas ref={ref} {...props} />
}
