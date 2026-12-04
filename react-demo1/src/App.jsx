import { useEffect, useState } from 'react'
import './App.css'

const INITIAL_BILLS = [
  {
    id: '2204812',
    committee: '정무위원회',
    title: '전자금융거래법 일부개정법률안',
    score: 92,
    summary: '선불전자지급수단 충전금 보호 강화 및 환불 기한 단축',
    status: 'done',
    hook: '페이 머니 잔액, 이제 법으로 100% 보호받는다?',
    script:
      '알뜰페이·각종 포인트 충전금! 앞으로는 사업자가 망해도 예치금 보호 의무가 강화되어 내 돈을 안전하게 돌려받을 수 있게 됩니다.',
  },
  {
    id: '2204799',
    committee: '국토교통위원회',
    title: '주택임대차보호법 일부개정법률안',
    summary: '전세 계약 시 임대인 국세·지방세 체납 정보 사전 고지 의무화',
    score: 89,
    status: 'done',
    hook: '전세 계약 전 집주인 세금 체납, 이제 무조건 공개!',
    script:
      '집주인의 체납 세금 때문에 보증금을 떼이는 일을 막기 위해, 계약 단계에서 체납 여부를 의무적으로 확인하도록 개정안이 발의되었습니다.',
  },
  {
    id: '2204765',
    committee: '과학기술정보방송통신위원회',
    title: '인공지능 발전과 신뢰 기반 조성 등에 관한 기본법안',
    summary: '생성형 AI 제작 콘텐츠에 워터마크·표시 의무 도입',
    score: 86,
    status: 'pending',
    hook: 'AI가 만든 영상·이미지, 표시 안 하면 과태료?',
    script:
      '딥페이크와 가짜뉴스를 막기 위해 AI가 생성한 이미지·영상에는 소비자가 알아볼 수 있는 표시(워터마크)를 넣도록 의무화하는 법안입니다.',
  },
  {
    id: '2204740',
    committee: '환경노동위원회',
    title: '근로기준법 일부개정법률안',
    summary: '육아기 근로시간 단축 대상 자녀 연령 확대 및 지원 강화',
    score: 81,
    status: 'pending',
    hook: '육아기 단축근무, 초등 고학년 자녀까지 늘어난다!',
    script:
      '맞벌이 부모의 돌봄 공백을 줄이기 위해 육아기 근로시간 단축을 신청할 수 있는 자녀 나이 기준을 상향하는 개정안입니다.',
  },
]

const STATUS_LABEL = {
  done: '생성 완료',
  rendering: '렌더링 중...',
  pending: '대기 중',
}

function App() {
  const [bills, setBills] = useState(INITIAL_BILLS)
  const [selectedId, setSelectedId] = useState(INITIAL_BILLS[0].id)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [isPlaying, setIsPlaying] = useState(false)
  const [progress, setProgress] = useState(35)

  const selectedBill = bills.find((b) => b.id === selectedId) || bills[0]
  const doneCount = bills.filter((b) => b.status === 'done').length
  const pendingCount = bills.filter((b) => b.status === 'pending').length

  useEffect(() => {
    if (!isPlaying) return
    const timer = setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 0 : prev + 5))
    }, 300)
    return () => clearInterval(timer)
  }, [isPlaying])

  const handleGenerateOne = (id) => {
    setBills((prev) =>
      prev.map((bill) => (bill.id === id ? { ...bill, status: 'rendering' } : bill))
    )
    setTimeout(() => {
      setBills((prev) =>
        prev.map((bill) => (bill.id === id ? { ...bill, status: 'done' } : bill))
      )
      setSelectedId(id)
    }, 1200)
  }

  const handleMorningBriefing = () => {
    const targets = bills.filter((b) => b.status === 'pending').map((b) => b.id)
    if (targets.length === 0) return

    setBills((prev) =>
      prev.map((bill) =>
        targets.includes(bill.id) ? { ...bill, status: 'rendering' } : bill
      )
    )
    setTimeout(() => {
      setBills((prev) =>
        prev.map((bill) =>
          targets.includes(bill.id) ? { ...bill, status: 'done' } : bill
        )
      )
    }, 1500)
  }

  const filteredBills = bills.filter((bill) => {
    const matchesFilter = filter === 'all' || bill.status === filter
    const matchesSearch =
      bill.title.includes(search) ||
      bill.committee.includes(search) ||
      bill.id.includes(search)
    return matchesFilter && matchesSearch
  })

  return (
    <div className="dashboard">
      <header className="topbar">
        <div className="brand">
          <div className="brand-row">
            <h1>입법 쇼츠 자동화 대시보드</h1>
            <span className="badge-mock">프로토타입 · 목업 데이터</span>
          </div>
          <p className="subtitle">
            열린국회정보 의안 수집 → AI 화제성 선별 → 9:16 세로형 쇼츠(1080×1920) 파이프라인
          </p>
        </div>

        <button
          className="btn-primary"
          onClick={handleMorningBriefing}
          disabled={pendingCount === 0}
        >
          {pendingCount > 0
            ? `오늘자 모닝 브리핑 일괄 생성 (${pendingCount}건)`
            : '모든 의안 쇼츠 생성 완료'}
        </button>
      </header>

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">오늘 수집된 의안</div>
          <div className="kpi-value">24건</div>
          <div className="kpi-sub">열린국회정보 API 연동 기준</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">AI 선별 통과</div>
          <div className="kpi-value">{bills.length}건</div>
          <div className="kpi-sub">화제성 점수 80점 이상</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">쇼츠 제작 완료</div>
          <div className="kpi-value">
            {doneCount} / {bills.length}건
          </div>
          <div className="kpi-sub">1080×1920 MP4 렌더링</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">파이프라인 운영 비용</div>
          <div className="kpi-value">0원</div>
          <div className="kpi-sub">공공 API + 무료 TTS/FFmpeg</div>
        </div>
      </section>

      <main className="main-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>의안 분석 및 제작 현황</h2>
            <div className="controls">
              <div className="filter-tabs">
                {[
                  { key: 'all', label: '전체' },
                  { key: 'done', label: '완료' },
                  { key: 'pending', label: '대기 중' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    className={`tab-btn ${filter === tab.key ? 'active' : ''}`}
                    onClick={() => setFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <input
                className="search-input"
                type="text"
                placeholder="의안명·상임위·번호 검색"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="bill-list">
            {filteredBills.map((bill) => (
              <article
                key={bill.id}
                className={`bill-card ${selectedId === bill.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(bill.id)}
              >
                <div className="bill-top">
                  <div className="bill-meta">
                    <span>의안번호 {bill.id}</span>
                    <span className="committee-tag">{bill.committee}</span>
                  </div>
                  <span className={`status-pill status-${bill.status}`}>
                    {STATUS_LABEL[bill.status]}
                  </span>
                </div>

                <h3 className="bill-title">{bill.title}</h3>
                <p className="bill-summary">{bill.summary}</p>

                <div className="bill-footer">
                  <div className="score-wrap">
                    <span>AI 점수 {bill.score}</span>
                    <div className="score-bar">
                      <div
                        className="score-fill"
                        style={{ width: `${bill.score}%` }}
                      />
                    </div>
                  </div>

                  {bill.status === 'done' ? (
                    <button
                      className="btn-small"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedId(bill.id)
                      }}
                    >
                      프리뷰 보기
                    </button>
                  ) : (
                    <button
                      className="btn-small generate"
                      disabled={bill.status === 'rendering'}
                      onClick={(e) => {
                        e.stopPropagation()
                        handleGenerateOne(bill.id)
                      }}
                    >
                      {bill.status === 'rendering' ? '생성 중...' : '쇼츠 생성'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <aside className="panel preview-panel">
          <div className="panel-header">
            <h2>9:16 쇼츠 미리보기</h2>
            <span className="committee-tag">1080×1920</span>
          </div>

          <div className="phone-frame">
            <span className="shorts-top-badge">입법 브리핑 · {selectedBill.committee}</span>

            <div className="shorts-center">
              <div className="shorts-hook">{selectedBill.hook}</div>
              <div className="shorts-caption">{selectedBill.summary}</div>
            </div>

            <div className="shorts-bottom">
              <div className="shorts-controls">
                <button
                  className="btn-small"
                  onClick={() => setIsPlaying((prev) => !prev)}
                >
                  {isPlaying ? '일시정지' : '재생 테스트'}
                </button>
                <span>의안 #{selectedBill.id}</span>
              </div>
              <div className="progress-track">
                <div className="progress-bar" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>

          <div className="script-box">
            <h3>AI 생성 내레이션 대본</h3>
            <p>{selectedBill.script}</p>
          </div>
        </aside>
      </main>
    </div>
  )
}

export default App
