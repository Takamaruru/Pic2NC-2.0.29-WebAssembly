import { useEffect } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { usePic2NcContext } from './Pic2NcContext'
import { LogoMark } from './Logo'
import EditPage from './EditPage'
import ParamsPage from './ParamsPage'
import ResultPage from './ResultPage'

const STEPS = [
  ['/', '画像・前処理'],
  ['/params', 'NCパラメータ'],
  ['/result', '結果'],
] as const

function AppLayout() {
  const { error, openFile } = usePic2NcContext()
  const { pathname } = useLocation()

  // 前の画面のスクロール位置が残り，次の画面が途中から表示されるのを防ぐ
  // (新しいChromeの scrollTo は Promise を返すので，useEffect の戻り値にしないこと)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (f) openFile(f)
      }}
    >
      <header className="app-header">
        <h1 className="wordmark">
          <LogoMark />
          Pic2NC
        </h1>
        <nav aria-label="作業の手順">
          <ol className="steps">
            {STEPS.map(([to, label], i) => (
              <li key={to}>
                <NavLink to={to} end={to === '/'}>
                  <span className="step-number">{i + 1}</span>
                  <span className="step-label">{label}</span>
                </NavLink>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <main>
        <Routes>
          <Route path="/" element={<EditPage />} />
          <Route path="/params" element={<ParamsPage />} />
          <Route path="/result" element={<ResultPage />} />
        </Routes>
      </main>
    </div>
  )
}

// URLを /#/params の形にして，静的サーバーに置いただけでも再読み込みで404にならないようにする
export default function Ruter() {
  return (
    <HashRouter>
      <AppLayout />
    </HashRouter>
  )
}
