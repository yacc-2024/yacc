import { NavBar } from '../../components/ui'
import { WeeklyTitleBadge } from '../../components/Badge'

const ROWS = [
  { rank: '第 1 名', title: '天榜·破晓执炬', style: 'tianbang1', note: '黑紫金 · 壹字灵印 · 榜首流光' },
  { rank: '第 2 名', title: '天榜·守夜星辰', style: 'tianbang2', note: '月华银蓝 · 贰字灵印' },
  { rank: '第 3 名', title: '天榜·回声之刃', style: 'tianbang3', note: '赤霞古铜 · 叁字灵印' },
  { rank: '第 4–20 名', title: '天榜·微光同行', style: 'tianbang4', note: '青玉墨绿 · 灵字灵印' },
]

export function PetTitlePreview() {
  return (
    <>
      <NavBar title="天榜称号铭牌预览" back />
      <div className="page__body">
        <p className="t-caption faint" style={{ marginBottom: 12 }}>
          灵宠战力榜每周一 00:00（北京时间）结算，前 20 名获得称号，有效期 7 天。
          下面是四档称号与铭牌的实际效果。
        </p>

        <div className="pet-title-preview">
          {ROWS.map((r) => (
            <div key={r.style} className="card pet-title-preview__row">
              <div className="pet-title-preview__rank">{r.rank}</div>
              <WeeklyTitleBadge title={r.title} style={r.style} />
              <div className="pet-title-preview__note">{r.note}</div>
            </div>
          ))}
        </div>

        <p className="t-caption faint" style={{ marginTop: 12 }}>
          同款铭牌会在个人主页 / 论坛 / 战力榜上显示；榜首铭牌带有流光动画，其余档位为静态样式。
        </p>
      </div>
    </>
  )
}
