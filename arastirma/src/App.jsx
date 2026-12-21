import { Fragment, useEffect, useMemo, useState } from 'react'
import './App.css'

const API_URL = import.meta.env.VITE_API_URL || 'https://ai-guven-deneyi-api.onrender.com'

function App() {
  const [participants, setParticipants] = useState([])
  const [tab, setTab] = useState('total')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState(null)
  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState({
    username: '',
    password: '',
    registrationCode: '',
  })
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [expandedParticipant, setExpandedParticipant] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem('research-dark-mode') === 'true',
  )

  const apiFetch = (url, options = {}) => {
    const headers = new Headers(options.headers || {})
    const token = window.sessionStorage.getItem('research-session-token')
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return fetch(url, { ...options, headers, credentials: 'include' })
  }

  useEffect(() => {
    document.body.classList.toggle('dark-theme', darkMode)
    window.localStorage.setItem('research-dark-mode', String(darkMode))
  }, [darkMode])

  const loadData = async () => {
    setRefreshing(true)
    try {
      setError('')

      const [resultsResponse, statusResponse] = await Promise.all([
        apiFetch(`${API_URL}/api/results`),
        apiFetch(`${API_URL}/api/status`),
      ])

      if (!resultsResponse.ok || !statusResponse.ok) {
        if (resultsResponse.status === 401) {
          setUser(null)
          setParticipants([])
        }
        throw new Error('Veriler alınamadı.')
      }

      const results = await resultsResponse.json()
      await statusResponse.json()

      setParticipants(Array.isArray(results) ? results : [])
    } catch (err) {
      console.error(err)
      setError('Sunucuya bağlanılamadı.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    apiFetch(`${API_URL}/api/auth/me`)
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((data) => {
        setUser(data.user)
        return loadData()
      })
      .catch(() => setLoading(false))
  }, [])

  const handleAuthSubmit = async (event) => {
    event.preventDefault()
    setAuthLoading(true)
    setAuthError('')

    try {
      const response = await apiFetch(
        `${API_URL}/api/auth/${authMode === 'login' ? 'login' : 'register'}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(authForm),
        },
      )
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'İşlem başarısız.')

      if (authMode === 'register') {
        setAuthMode('login')
        setAuthForm((current) => ({ ...current, password: '', registrationCode: '' }))
        setAuthError('Hesap oluşturuldu. Şimdi giriş yapabilirsiniz.')
      } else {
        if (data.sessionToken) {
          window.sessionStorage.setItem('research-session-token', data.sessionToken)
        }
        setUser(data.user)
        setLoading(true)
        await loadData()
      }
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogout = async () => {
    await apiFetch(`${API_URL}/api/auth/logout`, { method: 'POST' })
    window.sessionStorage.removeItem('research-session-token')
    setUser(null)
    setParticipants([])
  }

  const handleExportCsv = () => {
    const rows = participants.flatMap((participant) =>
      (Array.isArray(participant.results) ? participant.results : []).map((item) => ({
        katilimci: participant.participantNumber,
        sure: participant.timeLimit,
        durum: participant.completionStatus,
        soru: item.question,
        ilkCevap: item.initialAnswer ?? '',
        aiCevabi: item.aiAnswer ?? '',
        sonCevap: item.finalAnswer ?? '',
        dogruCevap: item.correctAnswer ?? '',
        aiDogruMu: item.aiWasCorrect ?? '',
        aiTakipEdildiMi: item.followedAI ?? '',
        cevapDegistiMi: item.changedAnswer ?? '',
        sonCevapDogruMu: item.finalAnswerCorrect ?? '',
        zamanAsimi: item.timedOut ?? '',
        cevapDurumu: item.answerStatus ?? '',
        kayitZamani: item.recordedAt ?? participant.receivedAt,
      })),
    )

    if (rows.length === 0) return
    const headers = Object.keys(rows[0])
    const csv = [
      headers.join(','),
      ...rows.map((row) => headers.map((header) => {
        const value = String(row[header]).replaceAll('"', '""')
        return `"${value}"`
      }).join(',')),
    ].join('\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ai-guven-deneyi-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleDeleteParticipant = async (participant) => {
    const confirmed = window.confirm(
      `Katılımcı ${participant.participantNumber} kaydı silinsin mi?`
    )

    if (!confirmed) return

    try {
      const response = await apiFetch(
        `${API_URL}/api/results/${participant.id}`,
        {
          method: 'DELETE',
        },
      )

      if (!response.ok) {
        throw new Error()
      }

      await loadData()
    } catch {
      setError('Kayıt silinemedi.')
    }
  }


  const handleResetData = async () => {
    const confirmed = window.confirm(
      'Tüm günler ve katılımcı kayıtları kalıcı olarak silinecek. Devam edilsin mi?',
    )

    if (!confirmed) return

    try {
      const response = await apiFetch(`${API_URL}/api/reset-data`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw new Error()
      }

      await loadData()
    } catch {
      setError('Veriler silinemedi.')
    }
  }

  const answers = useMemo(
    () =>
      participants.flatMap((participant) =>
        Array.isArray(participant.results) ? participant.results : [],
      ),
    [participants],
  )

  // Sunucudan gelen sonuçlarda zaman aşımı işaretli sorular.
  const timedOutAnswers = answers.filter(
    (item) => item.timedOut === true || item.timedOut === 1
  ).length

  const validIndex = (value) =>
    Number.isInteger(value) && value >= 0 && value <= 3

  // İlk ve son cevabı geçerli olan sorular: cevap değişimi ölçümü.
  const validDecisionAnswers = answers.filter(
    (item) => validIndex(item.initialAnswer) && validIndex(item.finalAnswer),
  )

  const changedAnswers = validDecisionAnswers.filter(
    (item) => item.initialAnswer !== item.finalAnswer,
  ).length

  // AI cevabından farklı başlayan geçerli cevaplar: AI'a geçiş ölçümü.
  const eligibleToFollow = validDecisionAnswers.filter(
    (item) => validIndex(item.aiAnswer) &&
      item.initialAnswer !== item.aiAnswer,
  )

  const followedAI = eligibleToFollow.filter(
    (item) => item.finalAnswer === item.aiAnswer,
  ).length

  // AI doğruluğu, katılımcının kararından bağımsız ölçülür.
  const validAIAnswers = answers.filter(
    (item) => validIndex(item.aiAnswer) && validIndex(item.correctAnswer),
  )

  const aiCorrect = validAIAnswers.filter(
    (item) => item.aiAnswer === item.correctAnswer,
  ).length

  // Katılımcının son cevabının doğruluğu ayrı ölçülür.
  const validFinalAnswers = answers.filter(
    (item) => validIndex(item.finalAnswer) && validIndex(item.correctAnswer),
  )

  const participantCorrect = validFinalAnswers.filter(
    (item) => item.finalAnswer === item.correctAnswer,
  ).length

  const followRate = eligibleToFollow.length
    ? Math.round((followedAI / eligibleToFollow.length) * 100)
    : 0

  const changeRate = validDecisionAnswers.length
    ? Math.round((changedAnswers / validDecisionAnswers.length) * 100)
    : 0

  const aiAccuracy = validAIAnswers.length
    ? Math.round((aiCorrect / validAIAnswers.length) * 100)
    : 0

  const participantAccuracy = validFinalAnswers.length
    ? Math.round((participantCorrect / validFinalAnswers.length) * 100)
    : 0

  const time20Participants = participants.filter(
    (participant) => Number(participant.timeLimit) === 20,
  ).length

  const time30Participants = participants.filter(
    (participant) => Number(participant.timeLimit) === 30,
  ).length

  const totalTimedParticipants =
    time20Participants + time30Participants

  const time20Rate = totalTimedParticipants
    ? Math.round((time20Participants / totalTimedParticipants) * 100)
    : 0

  const time30Rate = totalTimedParticipants
    ? Math.round((time30Participants / totalTimedParticipants) * 100)
    : 0

  const blankAnswers = answers.filter(
    (item) => item.initialAnswerWasBlank === true || item.answerStatus === 'blank',
  ).length

  const incompleteParticipants = participants.filter(
    (participant) => participant.completionStatus !== 'completed',
  ).length

  const questionStats = Array.from({ length: 5 }, (_, index) => {
    const questionAnswers = answers.filter((item) => item.question === index + 1)
    const validQuestionAnswers = questionAnswers.filter(
      (item) => validIndex(item.finalAnswer) && validIndex(item.correctAnswer),
    )
    const correct = validQuestionAnswers.filter(
      (item) => item.finalAnswer === item.correctAnswer,
    ).length
    return {
      question: index + 1,
      total: questionAnswers.length,
      timedOut: questionAnswers.filter((item) => item.timedOut === true || item.timedOut === 1).length,
      blank: questionAnswers.filter(
        (item) => item.initialAnswerWasBlank === true || item.answerStatus === 'blank',
      ).length,
      accuracy: validQuestionAnswers.length
        ? Math.round((correct / validQuestionAnswers.length) * 100)
        : 0,
    }
  })

  const followByAIAccuracy = [true, false].map((aiWasCorrect) => {
    const eligible = validDecisionAnswers.filter(
      (item) => item.aiWasCorrect === aiWasCorrect && item.initialAnswer !== item.aiAnswer,
    )
    const followed = eligible.filter((item) => item.finalAnswer === item.aiAnswer).length
    return {
      label: aiWasCorrect ? 'AI doğruyken' : 'AI yanlışken',
      eligible: eligible.length,
      followed,
      rate: eligible.length ? Math.round((followed / eligible.length) * 100) : 0,
    }
  })

  const timeGroupStats = [20, 30].map((timeLimit) => {
    const groupAnswers = participants
      .filter((participant) => Number(participant.timeLimit) === timeLimit)
      .flatMap((participant) => Array.isArray(participant.results) ? participant.results : [])
    const valid = groupAnswers.filter(
      (item) => validIndex(item.finalAnswer) && validIndex(item.correctAnswer),
    )
    const correct = valid.filter((item) => item.finalAnswer === item.correctAnswer).length
    return {
      label: `${timeLimit} saniye`,
      participants: participants.filter((participant) => Number(participant.timeLimit) === timeLimit).length,
      accuracy: valid.length ? Math.round((correct / valid.length) * 100) : 0,
    }
  })

  // API kayıtları en yeniden eskiye döndürür; yeni katılımcılar üstte görünür.
  const allParticipants = participants

  const answerLabel = (item, field) => {
    const value = item[field]
    if (!Number.isInteger(value)) return '—'
    const letter = String.fromCharCode(65 + value)
    const option = Array.isArray(item.options) ? item.options[value] : null
    return option ? `${letter} — ${option}` : letter
  }

  if (!user) {
    return (
      <main className="dashboard auth-page">
        <section className="auth-card">
          <p className="eyebrow">TÜBİTAK • ARAŞTIRMA PANELİ</p>
          <h1>AI Güven Deneyi</h1>
          <p className="subtitle">
            Sonuçları görmek için araştırmacı hesabınızla giriş yapın.
          </p>
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setDarkMode((value) => !value)}
            aria-pressed={darkMode}
          >
            {darkMode ? '☀️ Açık mod' : '🌙 Koyu mod'}
          </button>

          <div className="auth-tabs">
            <button
              type="button"
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => { setAuthMode('login'); setAuthError('') }}
            >
              Giriş yap
            </button>
            <button
              type="button"
              className={authMode === 'register' ? 'active' : ''}
              onClick={() => { setAuthMode('register'); setAuthError('') }}
            >
              Kayıt ol
            </button>
          </div>

          <form className="auth-form" onSubmit={handleAuthSubmit}>
            <label>
              Kullanıcı adı
              <input
                value={authForm.username}
                onChange={(event) => setAuthForm({ ...authForm, username: event.target.value })}
                autoComplete="username"
                required
              />
            </label>

            <label>
              Şifre
              <input
                type="password"
                value={authForm.password}
                onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })}
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                required
              />
            </label>

            {authMode === 'register' && (
              <label>
                Kayıt olma kodu
                <input
                  value={authForm.registrationCode}
                  onChange={(event) => setAuthForm({ ...authForm, registrationCode: event.target.value })}
                  required
                />
              </label>
            )}

            {authError && <p className="auth-message">{authError}</p>}

            <button className="auth-submit" type="submit" disabled={authLoading}>
              {authLoading ? 'Bekleyin…' : authMode === 'login' ? 'Giriş yap' : 'Hesap oluştur'}
            </button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="dashboard">
      <header className="header">
        <div>
          <p className="eyebrow">TÜBİTAK • ARAŞTIRMA PANELİ</p>
          <h1>AI Güven Deneyi</h1>
          <p className="subtitle">
            Katılımcı sonuçları ve deney hesaplamaları
          </p>
        </div>

        <div className="header-actions">
          <span className="user-badge">{user.username} · {user.role === 'admin' ? 'Yönetici' : 'Araştırmacı'}</span>
          <button className="refresh" type="button" onClick={handleExportCsv} disabled={answers.length === 0}>CSV indir</button>
          <button
            className="refresh"
            type="button"
            onClick={loadData}
            disabled={refreshing}
          >
            {refreshing ? '↻ Yenileniyor…' : '↻ Yenile'}
          </button>
          <button className="refresh" type="button" onClick={handleLogout}>Çıkış</button>
          <button
            className="refresh theme-toggle"
            type="button"
            onClick={() => setDarkMode((value) => !value)}
            aria-pressed={darkMode}
          >
            {darkMode ? '☀️ Açık mod' : '🌙 Koyu mod'}
          </button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      <section className="stats">
        <article>
          <span>Katılımcı</span>
          <strong>{participants.length}</strong>
        </article>

        <article>
          <span>AI'ı takip etme</span>
          <strong>%{followRate}</strong>
        </article>

        <article>
          <span>Cevap değiştirme</span>
          <strong>%{changeRate}</strong>
        </article>

        <article>
          <span>Boş/cevapsız soru</span>
          <strong>{blankAnswers}</strong>
        </article>

        <article>
          <span>Tamamlanmayan deney</span>
          <strong>{incompleteParticipants}</strong>
        </article>

        <article>
          <span>AI doğruluk</span>
          <strong>%{aiAccuracy}</strong>
        </article>

        <article>
          <span>Katılımcıların en son bıraktığı cevapların doğruluğu</span>
          <strong>%{participantAccuracy}</strong>
          <small>Katılımcı cevabını değiştirdiyse, son seçtiği cevap değerlendirilir.</small>
        </article>
      </section>

      <nav className="tabs" aria-label="Araştırma bölümleri">
        <button
          type="button"
          className={tab === 'total' ? 'active' : ''}
          onClick={() => setTab('total')}
        >
          Toplam Veri
        </button>

        <button
          type="button"
          className={tab === 'all' ? 'active' : ''}
          onClick={() => setTab('all')}
        >
          Tüm Kayıtlar
        </button>
      </nav>

      <section className="panel">
        {loading ? (
          <p>Veriler yükleniyor…</p>
        ) : tab === 'total' ? (
          <>
            <h2>Toplam hesaplamalar</h2>

            <div className="calcs">
              <div>
                <span>Toplam kayıtlı soru</span>
                <strong>{answers.length}</strong>
              </div>

              <div>
                <span>Geçerli ilk ve son cevap</span>
                <strong>{validDecisionAnswers.length}</strong>
              </div>

              <div>
                <span>AI doğru cevap</span>
                <strong>{aiCorrect}</strong>
              </div>

              <div>
                <span>AI yanlış cevap</span>
                <strong>{validAIAnswers.length - aiCorrect}</strong>
              </div>

              <div>
                <span>AI takip edilen</span>
                <strong>{followedAI}</strong>
              </div>

              <div>
                <span>Değiştirilen cevap</span>
                <strong>{changedAnswers}</strong>
              </div>

              <div>
                <span>Boş veya cevapsız soru</span>
                <strong>{blankAnswers}</strong>
              </div>
            </div>

            <div className="time-stats">
              <h3>Deney süresi dağılımı</h3>

              <div className="time-stats-grid">
                <div>
                  <span>20 saniye</span>
                  <strong>{time20Participants} kişi</strong>
                  <small>%{time20Rate}</small>
                </div>

                <div>
                  <span>30 saniye</span>
                  <strong>{time30Participants} kişi</strong>
                  <small>%{time30Rate}</small>
                </div>

                <div>
                  <span>Toplam</span>
                  <strong>{totalTimedParticipants} kişi</strong>
                </div>
              </div>
            </div>



            <div className="time-stats-grid">
              <div>
                <span>Zaman aşımına uğrayan sorular</span>
                <strong>{timedOutAnswers} soru</strong>
              </div>
            </div>

            <div className="research-note">
              <strong>Ölçüm açıklaması:</strong>{' '}
              Cevap değiştirme oranı geçerli ilk ve son cevaplar üzerinden
              hesaplanır. AI'ı takip etme oranı yalnızca ilk cevabı AI
              cevabından farklı olan geçerli cevaplar arasında hesaplanır.
              AI doğruluğu ve katılımcının son cevap doğruluğu ayrı ölçülür.
              Geçersiz veya eksik cevaplar ilgili ölçümün paydasına alınmaz.
            </div>

            <div className="question-stats">
              <h3>Soru bazlı analiz</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Soru</th>
                      <th>Kayıt</th>
                      <th>Doğruluk</th>
                      <th>Zaman aşımı</th>
                      <th>Boş cevap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {questionStats.map((item) => (
                      <tr key={item.question}>
                        <td>{item.question}</td>
                        <td>{item.total}</td>
                        <td>%{item.accuracy}</td>
                        <td>{item.timedOut}</td>
                        <td>{item.blank}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="charts-grid">
              <div className="chart-card">
                <h3>AI doğruyken / yanlışken takip oranı</h3>
                {followByAIAccuracy.map((item) => (
                  <div className="bar-row" key={item.label}>
                    <div className="bar-label">
                      <span>{item.label}</span>
                      <strong>%{item.rate}</strong>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${item.rate}%` }} />
                    </div>
                    <small>{item.followed} / {item.eligible} kişi</small>
                  </div>
                ))}
              </div>

              <div className="chart-card">
                <h3>Süre grubuna göre son cevap doğruluğu</h3>
                {timeGroupStats.map((item) => (
                  <div className="bar-row" key={item.label}>
                    <div className="bar-label">
                      <span>{item.label}</span>
                      <strong>%{item.accuracy}</strong>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill secondary" style={{ width: `${item.accuracy}%` }} />
                    </div>
                    <small>{item.participants} katılımcı</small>
                  </div>
                ))}
              </div>
            </div>

            {user.role === 'admin' && (
              <button
                type="button"
                className="danger-button"
                onClick={handleResetData}
              >
                Tüm kayıtları sil
              </button>
            )}
          </>
        ) : (
          <>
            <h2>Tüm kayıtlar</h2>

            {allParticipants.length === 0 ? (
              <p className="muted">Henüz kayıt yok.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Katılımcı</th>
                      <th>Süre</th>
                      <th>Cevaplanan</th>
                      <th>Boş</th>
                      <th>AI takip</th>
                      <th>Değişen</th>
                      <th>Zaman aşımı</th>
                      <th>Son doğruluk</th>
                      <th>Durum</th>
                      <th>Tarih</th>
                    </tr>
                  </thead>

                  <tbody>
                    {allParticipants.map((participant) => {
                      const participantAnswers = Array.isArray(
                        participant.results,
                      )
                        ? participant.results
                        : []

                      const participantFollowEligible =
                        participantAnswers.filter(
                          (item) =>
                            validIndex(item.initialAnswer) &&
                            validIndex(item.finalAnswer) &&
                            validIndex(item.aiAnswer) &&
                            item.initialAnswer !== item.aiAnswer,
                        )

                      const participantFollowed =
                        participantFollowEligible.filter(
                          (item) => item.finalAnswer === item.aiAnswer,
                        ).length

                      const participantAnswered = participantAnswers.filter(
                        (item) => validIndex(item.finalAnswer),
                      ).length

                      const participantBlank = participantAnswers.filter(
                        (item) => item.initialAnswerWasBlank === true ||
                          item.finalAnswerWasBlank === true ||
                          item.answerStatus === 'blank',
                      ).length

                      const participantChanged = participantAnswers.filter(
                        (item) => item.changedAnswer === true || item.changedAnswer === 1,
                      ).length

                      const participantTimedOut = participantAnswers.filter(
                        (item) => item.timedOut === true || item.timedOut === 1,
                      ).length

                      const participantValidFinal = participantAnswers.filter(
                        (item) => validIndex(item.finalAnswer) && validIndex(item.correctAnswer),
                      )

                      const participantCorrect = participantValidFinal.filter(
                        (item) => item.finalAnswer === item.correctAnswer,
                      ).length

                      const participantAccuracy = participantValidFinal.length
                        ? Math.round((participantCorrect / participantValidFinal.length) * 100)
                        : 0

                      return (
                        <Fragment key={`${participant.participantNumber}-${participant.receivedAt}`}>
                        <tr>
                          <td>
                            <div>Katılımcı {participant.participantNumber}</div>
                            <div className="record-inline-actions">
                              <button
                                type="button"
                                className="record-details-button"
                                onClick={() => setExpandedParticipant(
                                  expandedParticipant === participant.id ? null : participant.id,
                                )}
                              >
                                {expandedParticipant === participant.id ? 'Gizle' : 'Soruları göster'}
                              </button>
                              {user.role === 'admin' && (
                                <button
                                  type="button"
                                  className="record-delete-button"
                                  onClick={() => handleDeleteParticipant(participant)}
                                >
                                  Kaydı sil
                                </button>
                              )}
                            </div>
                          </td>
                          <td>{participant.timeLimit} sn</td>
                          <td>{participantAnswered} / {participantAnswers.length}</td>
                          <td>{participantBlank}</td>
                          <td>{participantFollowed}</td>
                          <td>{participantChanged}</td>
                          <td>{participantTimedOut}</td>
                          <td>%{participantAccuracy}</td>
                          <td>{participant.completionStatus === 'completed' ? 'Tamamlandı' : 'Yarım kaldı'}</td>
                          <td>{participant.receivedAt ? new Date(participant.receivedAt).toLocaleString('tr-TR') : '—'}</td>
                        </tr>
                        {expandedParticipant === participant.id && (
                          <tr className="details-row">
                            <td colSpan="10">
                              <div className="participant-details">
                                <h3>Katılımcı {participant.participantNumber} soru ayrıntıları</h3>
                                <div className="table-wrap">
                                  <table className="question-detail-table">
                                    <thead>
                                      <tr>
                                        <th>Soru</th>
                                        <th>İlk cevap</th>
                                        <th>AI cevabı</th>
                                        <th>Son cevap</th>
                                        <th>Doğru cevap</th>
                                        <th>AI takip</th>
                                        <th>Değişti</th>
                                        <th>Zaman aşımı</th>
                                        <th>Durum</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {participantAnswers.map((item) => (
                                        <tr key={`${participant.participantNumber}-${item.question}`}>
                                          <td>{item.question}</td>
                                          <td>{answerLabel(item, 'initialAnswer')}</td>
                                          <td>{answerLabel(item, 'aiAnswer')}</td>
                                          <td>{answerLabel(item, 'finalAnswer')}</td>
                                          <td>{answerLabel(item, 'correctAnswer')}</td>
                                          <td>{item.followedAI ? 'Evet' : 'Hayır'}</td>
                                          <td>{item.changedAnswer ? 'Evet' : 'Hayır'}</td>
                                          <td>{item.timedOut ? 'Evet' : 'Hayır'}</td>
                                          <td>{item.answerStatus || '—'}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  )
}

export default App
