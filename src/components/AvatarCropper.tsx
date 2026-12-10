import { ImageCropper } from './ImageCropper'

/** 头像裁剪：双指缩放、单指拖动，确认后输出方形 JPEG */
export function AvatarCropper({
  file,
  onCancel,
  onConfirm,
}: {
  file: File | null
  onCancel: () => void
  onConfirm: (dataUrl: string) => void
}) {
  return (
    <ImageCropper
      file={file}
      title="调整头像"
      aspect={1}
      viewWidth={260}
      outputWidth={256}
      maxBytes={180_000}
      focusY={0.42}
      round
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
