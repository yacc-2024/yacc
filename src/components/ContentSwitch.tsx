import { NavLink } from 'react-router-dom'
import { Icon } from './Icon'

/**
 * 「作品」这一个底栏入口下放了两类内容：影视作品和书架。
 * 用同一排切换，底栏就能保持 5 个标签、论坛继续在正中间。
 */
export function ContentSwitch({ value }: { value: 'works' | 'shelf' }) {
  return (
    <div className="content-switch" role="tablist" aria-label="内容分类">
      <NavLink
        to="/works"
        role="tab"
        aria-selected={value === 'works'}
        className="content-switch__item"
      >
        <Icon name="film" size={16} />
        影视作品
      </NavLink>
      <NavLink
        to="/shelf"
        role="tab"
        aria-selected={value === 'shelf'}
        className="content-switch__item"
      >
        <Icon name="book" size={16} />
        书架
      </NavLink>
    </div>
  )
}
