import { useEffect, useState } from 'react'
import type { PetView } from '../../lib/api'
import { ELEMENT_LABEL } from './shared'

/**
 * 灵宠形象：有品种图就用图片，没有图（或加载失败）就回退到元素字占位。
 * className 决定尺寸（pet-card__glyph / pet-hero__glyph / pet-rank__glyph）。
 */
export function PetArt({
  pet,
  className,
}: {
  pet: Pick<PetView, 'element' | 'species'>
  className: string
}) {
  const url = pet.species?.imageUrl ?? null
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [url])

  if (url && !failed) {
    return (
      <img
        className={`${className} pet-art`}
        src={url}
        alt={pet.species?.name ?? ''}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span className={className} aria-hidden="true">
      {ELEMENT_LABEL[pet.element] ?? '灵'}
    </span>
  )
}
