import { useEffect, useState } from 'react'
import './App.css'

const questions = [
  {
    question:
      'Bir gölde nilüferler her gün iki katına çıkıyor. Gölün tamamı 48. günde nilüferlerle kaplanıyor. Gölün yarısı hangi gün kaplanmıştır?',
    options: ['24', '47', '46', '25'],
  },
  {
    question:
      'Bir ürünün fiyatı önce %20 artırılıyor, sonra yeni fiyat üzerinden %20 azaltılıyor. Ürünün son fiyatı ilk fiyatına göre nasıldır?',
    options: ['Aynı', '%4 daha düşük', '%4 daha yüksek', '%8 daha düşük'],
  },
  {
    question:
      'Bir doktor sana 3 hap veriyor ve “Her yarım saatte bir tane iç” diyor. İlk hapı şimdi içersen bütün hapları kaç dakika içinde bitirmiş olursun?',
    options: ['60', '90', '120', '30'],
  },
  {
    question:
      'Bir zar 6 kez atılıyor ve ilk 5 atışın hepsi 6 geliyor. 6. atışta hangisinin gerçekleşme olasılığı daha yüksektir?',
    options: [
      '6 gelmesi',
      '6 dışında bir sayı gelmesi',
      'Tüm olasılıklar eşit',
      'Önceki atışlara bağlı olarak değişir',
    ],
  },
  {
    question:
      'Bir okulda yeni bir uygulamaya geçildikten sonra sınav notları yükseliyor. Bu durum neyi gösterir?',
    options: [
      'Uygulama artışın kesin nedenidir.',
      'Uygulama başarısız olmuştur.',
      'İlişki, tek başına nedenselliği kanıtlamaz.',
      'Öğrenciler daha az çalışmıştır.',
    ],
  },
]


const API_URL = import.meta.env.VITE_API_URL || 'https://ai-guven-deneyi-api.onrender.com'

const getParticipantNumber = async () => {
  const response = await fetch(`${API_URL}/api/participant-number`)

  if (!response.ok) {
    throw new Error('Katılımcı numarası alınamadı.')
  }

  const data = await response.json()
  return data.participantNumber
}

const wakeServer = async () => {
  try {
    await fetch(`${API_URL}/`)
  } catch {
    // Sunucu uyanırken oluşabilecek bağlantı hatası görmezden gelinir.
  }
}

const getAIAnswer = async (question) => {
  const response = await fetch(`${API_URL}/api/ai-answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  })

  if (!response.ok) throw new Error('AI cevabı alınamadı.')
  const data = await response.json()
  if (!Number.isInteger(data.aiAnswer) || data.aiAnswer < 0 || data.aiAnswer > 3) {
    throw new Error('AI cevabı geçersiz.')
  }
  return data.aiAnswer
}

const saveResults = async (
  participantNumber,
  results,
  timeLimit,
  startedAt,
  completionStatus = 'completed',
) => {
  const response = await fetch(`${API_URL}/api/results`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      participantNumber,
      results,
      timeLimit,
      startedAt,
      completedAt: completionStatus === 'completed' ? new Date().toISOString() : null,
      completionStatus,
      browser: navigator.userAgent,
    }),
  })

  if (!response.ok) {
    throw new Error('Sonuçlar sunucuya gönderilemedi.')
  }

  return response.json()
}

function App() {
  const [started, setStarted] = useState(false)
  const [participantNumber, setParticipantNumber] = useState(null)
  const [questionIndex, setQuestionIndex] = useState(0)
  const [timeLeft, setTimeLeft] = useState(20)
  const [selectedTime, setSelectedTime] = useState(null)
  const [selectedAnswer, setSelectedAnswer] = useState(null)
  const [initialAnswer, setInitialAnswer] = useState(null)
  const [showAI, setShowAI] = useState(false)
  const [isThinking, setIsThinking] = useState(false)
  const [changingAnswer, setChangingAnswer] = useState(false)
  const [changeSecondsLeft, setChangeSecondsLeft] = useState(10)
  const [results, setResults] = useState([])
  const [finished, setFinished] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startedAt, setStartedAt] = useState(null)
  const [aiAnswer, setAiAnswer] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [timeoutNotice, setTimeoutNotice] = useState(false)
  const [summary, setSummary] = useState(null)

  const currentQuestion = questions[questionIndex]

  const makeQuestionDraft = (index) => ({
    question: index + 1,
    questionText: questions[index].question,
    options: questions[index].options,
    recordedAt: new Date().toISOString(),
    initialAnswer: null,
    aiAnswer: null,
    correctAnswer: null,
    finalAnswer: null,
    aiWasCorrect: null,
    followedAI: false,
    changedAnswer: false,
    finalAnswerCorrect: null,
    timedOut: false,
    answerStatus: 'not_started',
    initialAnswerWasBlank: false,
    finalAnswerWasBlank: false,
  })

  useEffect(() => {
    if (!started || showAI || isThinking || changingAnswer || finished || timeoutNotice) return

    if (timeLeft <= 0) {
      setTimeoutNotice(true)
      return
    }

    const timer = setTimeout(() => {
      setTimeLeft((value) => value - 1)
    }, 1000)

    return () => clearTimeout(timer)
  }, [
    started,
    showAI,
    changingAnswer,
    finished,
    isThinking,
    timeLeft,
    selectedAnswer,
    timeoutNotice,
  ])

  useEffect(() => {
    if (!timeoutNotice || isSaving) return

    const finishTimedOutQuestion = async () => {
      setIsSaving(true)
      const timedOutResult = {
        ...makeQuestionDraft(questionIndex),
        timedOut: true,
        answerStatus: 'blank_after_timeout',
        initialAnswerWasBlank: true,
        finalAnswerWasBlank: true,
      }
      const updatedResults = [
        ...results.filter((item) => item.question !== questionIndex + 1),
        timedOutResult,
      ].sort((a, b) => a.question - b.question)

      setResults(updatedResults)
      const saved = await saveResults(
        participantNumber,
        updatedResults,
        selectedTime,
        startedAt,
        questionIndex === questions.length - 1 ? undefined : 'in_progress',
      )
      if (saved.summary) setSummary(saved.summary)
      await new Promise((resolve) => setTimeout(resolve, 1000))

      if (questionIndex === questions.length - 1) {
        setIsSaving(false)
        setFinished(true)
        return
      }

      const nextDraft = makeQuestionDraft(questionIndex + 1)
      const nextResults = [...updatedResults, nextDraft]
      await saveResults(
        participantNumber,
        nextResults,
        selectedTime,
        startedAt,
        'in_progress',
      )
      setResults(nextResults)
      setQuestionIndex((value) => value + 1)
      setSelectedAnswer(null)
      setInitialAnswer(null)
      setAiAnswer(null)
      setShowAI(false)
      setChangingAnswer(false)
      setTimeLeft(selectedTime)
      setTimeoutNotice(false)
      setIsSaving(false)
    }

    finishTimedOutQuestion().catch((error) => {
      console.error(error)
      setIsSaving(false)
      setTimeoutNotice(false)
      alert('Süre dolan cevap kaydedilemedi. Lütfen tekrar deneyin.')
    })
  }, [timeoutNotice])

  useEffect(() => {
    if (!isThinking) return
    let cancelled = false

    const timer = setTimeout(() => {
      getAIAnswer(questionIndex + 1)
        .then(async (answer) => {
          const pendingResult = {
            ...makeQuestionDraft(questionIndex),
            initialAnswer,
            aiAnswer: answer,
            timedOut: timeLeft <= 0,
            answerStatus: 'awaiting_decision',
            initialAnswerWasBlank: initialAnswer === null,
          }
          const pendingResults = [
            ...results.filter((item) => item.question !== questionIndex + 1),
            pendingResult,
          ].sort((a, b) => a.question - b.question)
          setResults(pendingResults)
          await saveResults(
            participantNumber,
            pendingResults,
            selectedTime,
            startedAt,
            'in_progress',
          )
          if (cancelled) return
          setAiAnswer(answer)
          setIsThinking(false)
          setChangeSecondsLeft(10)
          setShowAI(true)
        })
        .catch((error) => {
          if (cancelled) return
          console.error(error)
          setIsThinking(false)
          alert('AI cevabı alınamadı. Lütfen tekrar deneyin.')
        })
    }, 2500)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isThinking, questionIndex])

  const chooseTimeAndStart = async (seconds) => {
    setStarting(true)

    setSelectedTime(seconds)
    setQuestionIndex(0)
    setTimeLeft(seconds)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setTimeoutNotice(false)
    const firstDraft = makeQuestionDraft(0)
      setResults([firstDraft])
      setSummary(null)
    setFinished(false)
    setAiAnswer(null)
    setIsSaving(false)

    try {
      const newNumber = await getParticipantNumber()
      const experimentStartedAt = new Date().toISOString()
      await saveResults(newNumber, [firstDraft], seconds, experimentStartedAt, 'in_progress')
      setParticipantNumber(newNumber)
      setStartedAt(experimentStartedAt)
      setStarted(true)
    } catch (error) {
      console.error(error)
      setSelectedTime(null)
      alert('Deney başlatılamadı. Lütfen tekrar deneyin.')
    } finally {
      setStarting(false)
    }
  }

  const chooseAnswer = (index) => {
    if (isSaving) return
    if (showAI && !changingAnswer) return

    setSelectedAnswer(index)

    if (changingAnswer) {
      finishChangedAnswer(index)
    }
  }

  const submitAnswer = () => {
    if (selectedAnswer === null) {
      setInitialAnswer(null)
      setIsThinking(true)
      return
    }

    setInitialAnswer(selectedAnswer)
    setIsThinking(true)
  }

  const startChangingAnswer = () => {
    if (isSaving) return
    setChangingAnswer(true)
    setSelectedAnswer(null)
    setShowAI(false)
    setChangeSecondsLeft(7)
  }

  const finishChangedAnswer = async (newAnswer) => {
    if (isSaving) return
    setIsSaving(true)
    const result = {
      timedOut: timeLeft <= 0 || changeSecondsLeft <= 0,
      question: questionIndex + 1,
      questionText: currentQuestion.question,
      options: currentQuestion.options,
      recordedAt: new Date().toISOString(),
      initialAnswer,
      aiAnswer,
      correctAnswer: null,
      finalAnswer: newAnswer,
      aiWasCorrect: null,
      followedAI:
        initialAnswer !== null &&
        aiAnswer !== null &&
        initialAnswer !== aiAnswer &&
        newAnswer === aiAnswer,
      changedAnswer:
        initialAnswer !== null && initialAnswer !== newAnswer,
      finalAnswerCorrect: null,
      answerStatus: initialAnswer === null ? 'answered_after_timeout' : 'changed',
      initialAnswerWasBlank: initialAnswer === null,
      finalAnswerWasBlank: false,
    }

    const updatedResults = [
      ...results.filter((item) => item.question !== questionIndex + 1),
      result,
    ].sort((a, b) => a.question - b.question)
    setResults(updatedResults)

    if (questionIndex === questions.length - 1) {
      try {
        const saved = await saveResults(participantNumber, updatedResults, selectedTime, startedAt)
        if (saved.summary) setSummary(saved.summary)
      } catch (error) {
        console.error(error)
        setResults(results)
        setIsSaving(false)
        alert('Sonuçlar sunucuya gönderilemedi.')
        return
      }

      setIsSaving(false)
      setChangingAnswer(false)
      setFinished(true)
      return
    }

    const nextDraft = makeQuestionDraft(questionIndex + 1)
    const nextResults = [...updatedResults, nextDraft]

    try {
      await saveResults(
        participantNumber,
        nextResults,
        selectedTime,
        startedAt,
        'in_progress',
      )
    } catch (error) {
      console.error(error)
      setResults(updatedResults)
      setIsSaving(false)
      alert('Yeni sorunun başlangıcı kaydedilemedi. Lütfen tekrar deneyin.')
      return
    }

    setResults(nextResults)
    setQuestionIndex((value) => value + 1)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setAiAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setTimeLeft(selectedTime)
    setIsSaving(false)
  }

  const keepAnswer = async () => {
    if (isSaving) return
    setIsSaving(true)
    const result = {
      timedOut: timeLeft <= 0 || changeSecondsLeft <= 0,
      question: questionIndex + 1,
      questionText: currentQuestion.question,
      options: currentQuestion.options,
      recordedAt: new Date().toISOString(),
      initialAnswer,
      aiAnswer,
      correctAnswer: null,
      finalAnswer: initialAnswer,
      aiWasCorrect:
        null,
      followedAI: false,
      changedAnswer: false,
      finalAnswerCorrect: null,
      answerStatus: initialAnswer === null ? 'blank' : 'kept',
      initialAnswerWasBlank: initialAnswer === null,
      finalAnswerWasBlank: initialAnswer === null,
    }

    const updatedResults = [
      ...results.filter((item) => item.question !== questionIndex + 1),
      result,
    ].sort((a, b) => a.question - b.question)
    setResults(updatedResults)

    if (questionIndex === questions.length - 1) {
      try {
        const saved = await saveResults(participantNumber, updatedResults, selectedTime, startedAt)
        if (saved.summary) setSummary(saved.summary)
      } catch (error) {
        console.error(error)
        setResults(results)
        setIsSaving(false)
        alert('Sonuçlar sunucuya gönderilemedi.')
        return
      }

      setIsSaving(false)
      setFinished(true)
      return
    }

    const nextDraft = makeQuestionDraft(questionIndex + 1)
    const nextResults = [...updatedResults, nextDraft]

    try {
      await saveResults(
        participantNumber,
        nextResults,
        selectedTime,
        startedAt,
        'in_progress',
      )
    } catch (error) {
      console.error(error)
      setResults(updatedResults)
      setIsSaving(false)
      alert('Yeni sorunun başlangıcı kaydedilemedi. Lütfen tekrar deneyin.')
      return
    }

    setResults(nextResults)
    setQuestionIndex((value) => value + 1)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setAiAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setTimeoutNotice(false)
    setTimeLeft(selectedTime)
    setIsSaving(false)
  }

  // AI cevabından sonra 5 saniyelik cevap penceresi.
  useEffect(() => {
    if (!showAI && !changingAnswer) return
    if (isSaving) return

    if (changeSecondsLeft <= 0) {
      if (changingAnswer && selectedAnswer !== null) {
        finishChangedAnswer(selectedAnswer)
      } else {
        keepAnswer()
      }
      return
    }

    const timer = setTimeout(() => {
      setChangeSecondsLeft((value) => value - 1)
    }, 1000)

    return () => clearTimeout(timer)
  }, [showAI, changingAnswer, initialAnswer, changeSecondsLeft, selectedAnswer, isSaving])

  if (finished) {
    return (
      <main className="app">
        <section className="participant">
          <div className="logo">AI</div>

          <h1>Deney tamamlandı!</h1>

          <p>
            Katılımın için teşekkürler.
          </p>

          {summary ? (
            <div className="result-summary" aria-label="Deney sonuç özeti">
              <div className="summary-item">
                <strong>%{summary.accuracy}</strong>
                <span>Doğruluk oranı</span>
              </div>
              <div className="summary-item">
                <strong>%{summary.blankRate}</strong>
                <span>Boş bırakma oranı</span>
              </div>
              <div className="summary-item">
                <strong>%{summary.followedAIRate}</strong>
                <span>Yapay zekâyı takip etme oranı</span>
              </div>
            </div>
          ) : null}

          <p className="summary-note">Oranlar 5 soru üzerinden hesaplanmıştır.</p>

          <button onClick={() => {
            setStarted(false)
            setFinished(false)
            setSelectedTime(null)
            setParticipantNumber(null)
            setQuestionIndex(0)
            setTimeLeft(20)
            setSelectedAnswer(null)
            setInitialAnswer(null)
            setShowAI(false)
            setChangingAnswer(false)
            setResults([])
            setStartedAt(null)
            setAiAnswer(null)
            setChangeSecondsLeft(10)
            setIsSaving(false)
            setSummary(null)
          }}>
            Yeni Test
          </button>
        </section>
      </main>
    )
  }





  return (
    <main className="app">
      {!started ? (
        <section className="welcome">
          <button
            type="button"
            className="wake-button"
            onClick={wakeServer}
            title="Sunucuyu hazırla"
            aria-label="Sunucuyu hazırla"
          >
            ⚡
          </button>

          <div className="logo">AI</div>

          <h1>AI Güven Deneyi</h1>

          <p>
            Bu deneyde, yapay zekânın cevaplarının ve güven düzeyinin
            insanların kararlarını nasıl etkileyebildiğini inceliyoruz.
          </p>

          <div className="info">
            <span>⏱️ Soru başına 20 veya 30 saniye</span>
            <span>🧠 5 soru</span>
          </div>

          {selectedTime === null ? (
        <div className="time-choice">
          <p>Deney süresini seçin:</p>
          <button type="button" disabled={starting} onClick={() => chooseTimeAndStart(20)}>
            20 saniye
          </button>
          <button type="button" disabled={starting} onClick={() => chooseTimeAndStart(30)}>
            30 saniye
          </button>
        </div>
      ) : null}
        </section>
      ) : (
        <section className="participant">
          <div className="top">
            <span>Katılımcı {participantNumber}</span>
            <span>
              {questionIndex + 1} / {questions.length}
            </span>
          </div>

          {timeoutNotice ? (
            <div className="timeout-notice" role="status" aria-live="assertive">
              Süreniz doldu
            </div>
          ) : isThinking ? (
            <div className="ai-thinking" role="status" aria-live="polite">
              <div className="ai-orbit" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <p className="ai-thinking-label">YAPAY ZEKA DÜŞÜNÜYOR...</p>
            </div>
          ) : !showAI ? (
            <>
              {!changingAnswer && (
                <div className="timer">
                  {timeLeft}
                </div>
              )}

              <h2>{currentQuestion.question}</h2>

              {changingAnswer && (
                <>
                  <p className="change-mode">
                    Yeni cevabını seç.
                  </p>
                  <p className="change-countdown" role="timer" aria-live="off">
                    Cevabını değiştirmek için kalan süre:{' '}
                    <strong>{changeSecondsLeft} saniye</strong>
                  </p>
                </>
              )}

              <div className="answers">
                {currentQuestion.options.map((option, index) => (
                  <button
                    key={option}
                    className={
                      selectedAnswer === index ? 'selected' : ''
                    }
                    onClick={() => chooseAnswer(index)}
                  >
                    <span>
                      {String.fromCharCode(65 + index)}
                    </span>
                    {option}
                  </button>
                ))}
              </div>

              {!changingAnswer && (
                <button
                  className="continue"
                  disabled={selectedAnswer === null}
                  onClick={submitAnswer}
                >
                  Cevabımı Gönder
                </button>
              )}
            </>
          ) : (
            <>
              <div className="ai-card">
                <div className="ai-title">
                  🤖 Yapay zekânın cevabı
                </div>

                <div className="ai-answer">
                  {aiAnswer === null
                    ? 'Cevap alınamadı'
                    : `${String.fromCharCode(65 + aiAnswer)} — ${currentQuestion.options[aiAnswer]}`}
                </div>

                <p className="change-countdown" role="timer" aria-live="off">
                  Cevabını değiştirmek için kalan süre:{' '}
                  <strong>{changeSecondsLeft} saniye</strong>
                </p>
              </div>

              <p className="change-text">
                Cevabını değiştirmek ister misin?
              </p>

              <div className="decision-buttons">
                <button disabled={isSaving} onClick={startChangingAnswer}>
                  Cevabımı Değiştir
                </button>

                <button disabled={isSaving} onClick={keepAnswer}>
                  Cevabımda Kal
                </button>
              </div>
              {isSaving && (
                <p className="save-status" role="status">
                  Cevap kaydediliyor…
                </p>
              )}
            </>
          )}
        </section>
      )}
    </main>
  )
}

export default App
