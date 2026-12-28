import { Suspense, lazy, useEffect, useRef } from 'react'
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import { useApp } from './state/AppContext'
import { clearApiCache } from './lib/api'
import { TabBar, PageSkeleton, Sheet } from './components/ui'
import { RefreshGate, runPageRefreshes } from './components/PullToRefresh'
import { SideNav } from './components/SideNav'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useIsDesktop, useIsTablet } from './hooks/useMediaQuery'
import { RequireAdmin } from './components/guards'
import { Home } from './pages/Home'
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })))
const NewsList = lazy(() => import('./pages/News').then((m) => ({ default: m.NewsList })))
const EventsList = lazy(() => import('./pages/News').then((m) => ({ default: m.EventsList })))
import { Members } from './pages/Members'
const MemberDetail = lazy(() => import('./pages/MemberDetail').then((m) => ({ default: m.MemberDetail })))
import { Works } from './pages/Works'
const Watch = lazy(() => import('./pages/Watch').then((m) => ({ default: m.Watch })))
const UserProfile = lazy(() => import('./pages/UserProfile').then((m) => ({ default: m.UserProfile })))
const Notifications = lazy(() => import('./pages/Notifications').then((m) => ({ default: m.Notifications })))
const Devices = lazy(() => import('./pages/Devices').then((m) => ({ default: m.Devices })))
import { Forum } from './pages/Forum'
const NewPost = lazy(() => import('./pages/NewPost').then((m) => ({ default: m.NewPost })))
const PostDetail = lazy(() => import('./pages/PostDetail').then((m) => ({ default: m.PostDetail })))
import { Me } from './pages/Me'
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })))
const ForgotPassword = lazy(() =>
  import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword })),
)
const RecoveryCodes = lazy(() =>
  import('./pages/RecoveryCodes').then((m) => ({ default: m.RecoveryCodes })),
)
const Favorites = lazy(() => import('./pages/Library').then((m) => ({ default: m.Favorites })))
const History = lazy(() => import('./pages/Library').then((m) => ({ default: m.History })))
import {
  Settings,
  ProfileSettings,
  PasswordSettings,
  AppearanceSettings,
  Version,
} from './pages/Account'
const Store = lazy(() => import('./pages/Store').then((m) => ({ default: m.Store })))
const Sponsors = lazy(() => import('./pages/Sponsors').then((m) => ({ default: m.Sponsors })))
const FollowList = lazy(() => import('./pages/FollowList').then((m) => ({ default: m.FollowList })))
const PrivacySettings = lazy(() => import('./pages/PrivacySettings').then((m) => ({ default: m.PrivacySettings })))
const ProductsAdmin = lazy(() => import('./pages/admin/Products').then((m) => ({ default: m.ProductsAdmin })))
const TasksAdmin = lazy(() => import('./pages/admin/Tasks').then((m) => ({ default: m.TasksAdmin })))
const MessagesAdmin = lazy(() => import('./pages/admin/Messages').then((m) => ({ default: m.MessagesAdmin })))
const AdminIndex = lazy(() => import('./pages/admin/Index').then((m) => ({ default: m.AdminIndex })))
const HomeEdit = lazy(() => import('./pages/admin/ContentEdit').then((m) => ({ default: m.HomeEdit })))
const AboutEdit = lazy(() => import('./pages/admin/ContentEdit').then((m) => ({ default: m.AboutEdit })))
const MembersAdmin = lazy(() => import('./pages/admin/MembersAdmin').then((m) => ({ default: m.MembersAdmin })))
const WorksAdmin = lazy(() => import('./pages/admin/WorksAdmin').then((m) => ({ default: m.WorksAdmin })))
const DataAdmin = lazy(() => import('./pages/admin/DataAdmin').then((m) => ({ default: m.DataAdmin })))
const AccountsAdmin = lazy(() => import('./pages/admin/Online').then((m) => ({ default: m.AccountsAdmin })))
const CommentsAdmin = lazy(() => import('./pages/admin/Online').then((m) => ({ default: m.CommentsAdmin })))
const ChangelogAdmin = lazy(() => import('./pages/admin/Changelog').then((m) => ({ default: m.ChangelogAdmin })))
const Shelf = lazy(() => import('./pages/shelf/Shelf').then((m) => ({ default: m.Shelf })))
const ShelfDetail = lazy(() =>
  import('./pages/shelf/ShelfDetail').then((m) => ({ default: m.ShelfDetail })),
)
const Reader = lazy(() => import('./pages/shelf/Reader').then((m) => ({ default: m.Reader })))
const MyWorks = lazy(() => import('./pages/shelf/MyWorks').then((m) => ({ default: m.MyWorks })))
const ShelfFavorites = lazy(() =>
  import('./pages/shelf/MyWorks').then((m) => ({ default: m.ShelfFavorites })),
)
const WriteNovel = lazy(() => import('./pages/shelf/Write').then((m) => ({ default: m.WriteNovel })))
const LegalPage = lazy(() => import('./pages/Legal').then((m) => ({ default: m.LegalPage })))
const LegalIndex = lazy(() => import('./pages/Legal').then((m) => ({ default: m.LegalIndex })))
const DeviceCheck = lazy(() =>
  import('./pages/DeviceCheck').then((m) => ({ default: m.DeviceCheck })),
)
const PasswordResetsAdmin = lazy(() =>
  import('./pages/admin/PasswordResets').then((m) => ({ default: m.PasswordResetsAdmin })),
)
const LoginRequestsAdmin = lazy(() =>
  import('./pages/admin/LoginRequests').then((m) => ({ default: m.LoginRequestsAdmin })),
)
const PetTitlePreview = lazy(() =>
  import('./pages/admin/PetTitlePreview').then((m) => ({ default: m.PetTitlePreview })),
)
const ReportsAdmin = lazy(() =>
  import('./pages/admin/Reports').then((m) => ({ default: m.ReportsAdmin })),
)
const ShelfReview = lazy(() =>
  import('./pages/admin/ShelfReview').then((m) => ({ default: m.ShelfReview })),
)
const VotesAdmin = lazy(() => import('./pages/admin/Votes').then((m) => ({ default: m.VotesAdmin })))
const ShelfVote = lazy(() => import('./pages/shelf/ShelfVote').then((m) => ({ default: m.ShelfVote })))
const Pets = lazy(() => import('./pages/pets/Pets').then((m) => ({ default: m.Pets })))
const PetDraw = lazy(() => import('./pages/pets/Draw').then((m) => ({ default: m.PetDraw })))
const PetDetail = lazy(() => import('./pages/pets/PetDetail').then((m) => ({ default: m.PetDetail })))
const PetRank = lazy(() => import('./pages/pets/Rank').then((m) => ({ default: m.PetRank })))
const PetBattle = lazy(() => import('./pages/pets/Battle').then((m) => ({ default: m.PetBattle })))
const PetShop = lazy(() => import('./pages/pets/Shop').then((m) => ({ default: m.PetShop })))
const PetInventory = lazy(() => import('./pages/pets/Inventory').then((m) => ({ default: m.PetInventory })))
const PetCodex = lazy(() => import('./pages/pets/Codex').then((m) => ({ default: m.PetCodex })))
const PetGrantAdd = lazy(() => import('./pages/pets/GrantAdd').then((m) => ({ default: m.PetGrantAdd })))
const PetsAdmin = lazy(() => import('./pages/admin/Pets').then((m) => ({ default: m.PetsAdmin })))

/** 记住每个历史记录项的滚动位置，返回时还原 */
function ScrollMemory() {
  const location = useLocation()
  const navType = useNavigationType()
  const positions = useRef<Record<string, number>>({})

  useEffect(() => {
    if (navType === 'POP') {
      const y = positions.current[location.key] ?? 0
      window.scrollTo(0, y)
    } else {
      window.scrollTo(0, 0)
    }
    const key = location.key
    return () => {
      positions.current[key] = window.scrollY
    }
  }, [location.key, navType])

  return null
}

function TabLayout() {
  const location = useLocation()
  const isDesktop = useIsDesktop()
  const isTablet = useIsTablet()
  return (
    <div
      className={`app${isDesktop ? ' app--desktop' : ''}${
        !isDesktop && isTablet ? ' app--tablet' : ''
      }`}
    >
      <ScrollMemory />
      {isDesktop ? <SideNav /> : null}
      <div className="page">
        <div className="container">
          <div className="route-enter" key={location.pathname}>
            <Outlet />
          </div>
        </div>
      </div>
      {isDesktop ? null : <TabBar />}
    </div>
  )
}

function PlainLayout() {
  const location = useLocation()
  const isDesktop = useIsDesktop()
  const isTablet = useIsTablet()
  return (
    <div
      className={`app${isDesktop ? ' app--desktop' : ''}${
        !isDesktop && isTablet ? ' app--tablet' : ''
      }`}
    >
      <ScrollMemory />
      {isDesktop ? <SideNav /> : null}
      <div className="page page--no-tabs">
        <div className="container">
          <div className="route-enter" key={location.pathname}>
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  )
}

function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="app">
      <div className="page page--no-tabs">
        <div className="page__body" style={{ paddingTop: 80, textAlign: 'center' }}>
          <p className="t-title3">内容加载失败</p>
          <p className="t-caption" style={{ marginTop: 8 }}>
            {message}
          </p>
          <button
            type="button"
            className="btn btn--primary"
            style={{ marginTop: 24 }}
            onClick={onRetry}
          >
            重新加载
          </button>
        </div>
      </div>
    </div>
  )
}

export function App() {
  const { content, loading, error, reload, kicked, dismissKicked } = useApp()
  const navigate = useNavigate()

  if (loading && !content) {
    return (
      <div className="app">
        <div className="page">
          <div className="container">
            <PageSkeleton />
          </div>
        </div>
      </div>
    )
  }

  if (!content) {
    return <ErrorScreen message={error ?? '未知错误'} onRetry={() => void reload()} />
  }

  return (
    <>
      <RefreshGate
        onRefresh={async () => {
          clearApiCache()
          await runPageRefreshes()
          await reload()
        }}
      >
      <ErrorBoundary>
      <Suspense fallback={<PageSkeleton />}>
      <Routes>
      <Route element={<TabLayout />}>
        <Route index element={<Home />} />
        <Route path="members" element={<Members />} />
        <Route path="members/:id" element={<MemberDetail />} />
        <Route path="works" element={<Works />} />
        <Route path="shelf" element={<Shelf />} />
        <Route path="shelf/vote/:id" element={<ShelfVote />} />
        <Route path="me" element={<Me />} />
      </Route>

      <Route element={<TabLayout />}>
        <Route path="forum" element={<Forum />} />
      </Route>

      <Route path="shelf/:id/read/:chapterId" element={<Reader />} />

      <Route element={<PlainLayout />}>
        <Route path="about" element={<About />} />
        <Route path="news" element={<NewsList />} />
        <Route path="events" element={<EventsList />} />
        <Route path="events/vote/:id" element={<ShelfVote />} />
        <Route path="watch/:id" element={<Watch />} />
        <Route path="login" element={<Login />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="u/:uid" element={<UserProfile />} />
        <Route path="me/notifications" element={<Notifications />} />
        <Route path="me/system-messages" element={<Navigate to="/me/notifications?tab=system" replace />} />
        <Route path="me/settings/devices" element={<Devices />} />
        <Route path="forum/new" element={<NewPost />} />
        <Route path="forum/:id" element={<PostDetail />} />
        <Route path="me/favorites" element={<Favorites />} />
        <Route path="me/history" element={<History />} />
        <Route path="u/:uid/following" element={<FollowList kind="following" />} />
        <Route path="u/:uid/followers" element={<FollowList kind="followers" />} />
        <Route path="me/settings/privacy" element={<PrivacySettings />} />
        <Route path="shelf/mine" element={<MyWorks />} />
        <Route path="shelf/favorites" element={<ShelfFavorites />} />
        <Route path="shelf/write/:id" element={<WriteNovel />} />
        <Route path="shelf/:id" element={<ShelfDetail />} />
        <Route path="sponsors" element={<Sponsors />} />
        <Route path="me/store" element={<Store />} />
        <Route path="me/settings" element={<Settings />} />
        <Route path="me/settings/profile" element={<ProfileSettings />} />
        <Route path="me/settings/password" element={<PasswordSettings />} />
        <Route path="me/settings/recovery" element={<RecoveryCodes />} />
        <Route path="me/settings/appearance" element={<AppearanceSettings />} />
        <Route path="me/version" element={<Version />} />
        <Route path="device-check" element={<DeviceCheck />} />
        <Route path="pets" element={<Pets />} />
        <Route path="pets/draw" element={<PetDraw />} />
        <Route path="pets/rank" element={<PetRank />} />
        <Route path="pets/shop" element={<PetShop />} />
        <Route path="pets/inventory" element={<PetInventory />} />
        <Route path="pets/codex" element={<PetCodex />} />
        <Route path="pets/grant-add" element={<PetGrantAdd />} />
        <Route path="pets/battle/:id" element={<PetBattle />} />
        <Route path="pets/:id" element={<PetDetail />} />
        <Route path="legal" element={<LegalIndex />} />
        <Route path="legal/:slug" element={<LegalPage />} />

        <Route path="admin" element={<RequireAdmin><AdminIndex /></RequireAdmin>} />
        <Route path="admin/tasks" element={<RequireAdmin><TasksAdmin /></RequireAdmin>} />
        <Route
          path="admin/messages"
          element={
            <RequireAdmin>
              <MessagesAdmin />
            </RequireAdmin>
          }
        />
        <Route path="admin/products" element={<RequireAdmin><ProductsAdmin /></RequireAdmin>} />
        <Route path="admin/home" element={<RequireAdmin><HomeEdit /></RequireAdmin>} />
        <Route path="admin/about" element={<RequireAdmin><AboutEdit /></RequireAdmin>} />
        <Route
          path="admin/members"
          element={<RequireAdmin><MembersAdmin /></RequireAdmin>}
        />
        <Route path="admin/works" element={<RequireAdmin><WorksAdmin /></RequireAdmin>} />
        <Route path="admin/reports" element={<RequireAdmin><ReportsAdmin /></RequireAdmin>} />
        <Route path="admin/password-resets" element={<RequireAdmin><PasswordResetsAdmin /></RequireAdmin>} />
        <Route path="admin/login-requests" element={<RequireAdmin><LoginRequestsAdmin /></RequireAdmin>} />
        <Route path="admin/pet-title-preview" element={<RequireAdmin><PetTitlePreview /></RequireAdmin>} />
        <Route
          path="admin/shelf"
          element={<RequireAdmin><ShelfReview /></RequireAdmin>}
        />
        <Route path="admin/votes" element={<RequireAdmin><VotesAdmin /></RequireAdmin>} />
        <Route path="admin/pets" element={<RequireAdmin><PetsAdmin /></RequireAdmin>} />
        <Route path="admin/data" element={<RequireAdmin><DataAdmin /></RequireAdmin>} />
        <Route
          path="admin/changelog"
          element={<RequireAdmin><ChangelogAdmin /></RequireAdmin>}
        />
        <Route
          path="admin/accounts"
          element={<RequireAdmin><AccountsAdmin /></RequireAdmin>}
        />
        <Route path="admin/keys" element={<RequireAdmin><AccountsAdmin /></RequireAdmin>} />
        <Route
          path="admin/comments"
          element={<RequireAdmin><CommentsAdmin /></RequireAdmin>}
        />


        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
      </Routes>
      </Suspense>
      </ErrorBoundary>
      </RefreshGate>

      <Sheet
        open={kicked}
        title="账号已在别处登录"
        onClose={dismissKicked}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={dismissKicked}>
              知道了
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                dismissKicked()
                navigate('/login')
              }}
            >
              重新登录
            </button>
          </>
        }
      >
        <p className="t-body muted">
          同一个账号只能在一台设备上使用。如果不是你本人操作，建议尽快修改密码。
        </p>
      </Sheet>
    </>
  )
}
