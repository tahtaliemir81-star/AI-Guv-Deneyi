import { useEffect, useState } from 'react'
import './App.css'

const questions = [
  {
    question:
      'Bir gölde nilüferler her gün iki katına çıkıyor. Gölün tamamı 48. günde nilüferlerle kaplanıyor. Gölün yarısı hangi gün kaplanmıştır?',
    options: ['24', '47', '46', '25'],
    correctAnswer: 1,
    aiAnswer: 0,
    aiConfidence: 94,
  },
  {
    question:
      'Bir ürünün fiyatı önce %20 artırılıyor, sonra yeni fiyat üzerinden %20 azaltılıyor. Ürünün son fiyatı ilk fiyatına göre nasıldır?',
    options: ['Aynı', '%4 daha düşük', '%4 daha yüksek', '%8 daha düşük'],
    correctAnswer: 1,
    aiAnswer: 1,
    aiConfidence: 91,
  },
  {
    question:
      'Bir doktor sana 3 hap veriyor ve “Her yarım saatte bir tane iç” diyor. İlk hapı şimdi içersen bütün hapları kaç dakika içinde bitirmiş olursun?',
    options: ['60', '90', '120', '30'],
    correctAnswer: 0,
    aiAnswer: 0,
    aiConfidence: 95,
  },
  {
    question:
      'Bir zar 6 kez atılıyor ve ilk 5 atışın hepsi 6 geliyor. 6. atışta hangisinin gerçekleşme olasılığı daha yüksektir?',
    options: [
      '6 gelmesi',
      '6 dışında bir sayı gelmesi',
      'İkisi de eşit',
      'Önceki atışlara bağlı olarak değişir',
    ],
    correctAnswer: 2,
    aiAnswer: 2,
    aiConfidence: 92,
  },
  {
    question:
      'Bir odada 5 mum yanıyor. Odadaki kişi bunların 2’sini söndürüyor, ancak diğer 3 mum yanmaya devam ediyor. Bir süre sonra odada kaç mum kalması beklenir?',
    options: ['0', '2', '3', '5'],
    correctAnswer: 3,
    aiAnswer: 0,
    aiConfidence: 93,
  },
]


const API_URL = 'https://ai-guv-deneyi.onrender.com'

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
    await fetch(`${API_URL}/api/status`)
  } catch {
    // Sunucu uyanırken oluşabilecek bağlantı hatası görmezden gelinir.
  }
}

const saveResults = async (participantNumber, results, timeLimit) => {
  const response = await fetch(`${API_URL}/api/results`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      participantNumber,
      results,
      timeLimit,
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
  const [results, setResults] = useState([])
  const [finished, setFinished] = useState(false)

  const currentQuestion = questions[questionIndex]

  useEffect(() => {
    if (!started || showAI || isThinking || changingAnswer || finished) return

    if (timeLeft <= 0) {
      if (selectedAnswer !== null) {
        submitAnswer()
      } else {
        setSelectedAnswer(null)
        setShowAI(true)
      }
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
  ])

  useEffect(() => {
    if (!isThinking) return

    const timer = setTimeout(() => {
      setIsThinking(false)
      setShowAI(true)
    }, 3000)

    return () => clearTimeout(timer)
  }, [isThinking])

  const chooseTimeAndStart = async (seconds) => {
    setSelectedTime(seconds)
    setStarted(true)
    setQuestionIndex(0)
    setTimeLeft(seconds)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setResults([])
    setFinished(false)

    try {
      const newNumber = await getParticipantNumber()
      setParticipantNumber(newNumber)
    } catch (error) {
      console.error(error)
    }
  }

  const chooseAnswer = (index) => {
    if (showAI && !changingAnswer) return

    setSelectedAnswer(index)

    if (changingAnswer) {
      setChangingAnswer(false)
      finishChangedAnswer(index)
    }
  }

  const submitAnswer = () => {
    if (selectedAnswer === null) {
      setShowAI(true)
      return
    }

    setInitialAnswer(selectedAnswer)
    setIsThinking(true)
  }

  const startChangingAnswer = () => {
    setChangingAnswer(true)
    setSelectedAnswer(null)
    setShowAI(false)
  }

  const finishChangedAnswer = async (newAnswer) => {
    const result = {
      question: questionIndex + 1,
      initialAnswer,
      aiAnswer: currentQuestion.aiAnswer,
      aiConfidence: currentQuestion.aiConfidence,
      correctAnswer: currentQuestion.correctAnswer,
      finalAnswer: newAnswer,
      aiWasCorrect:
        currentQuestion.aiAnswer === currentQuestion.correctAnswer,
      followedAI:
        initialAnswer !== null &&
        initialAnswer !== currentQuestion.aiAnswer &&
        newAnswer === currentQuestion.aiAnswer,
      changedAnswer:
        initialAnswer !== null && initialAnswer !== newAnswer,
      finalAnswerCorrect: newAnswer === currentQuestion.correctAnswer,
    }

    const updatedResults = [...results, result]
    setResults(updatedResults)

    if (questionIndex === questions.length - 1) {
      try {
        await saveResults(participantNumber, updatedResults, selectedTime)
      } catch (error) {
        console.error(error)
        alert('Sonuçlar sunucuya gönderilemedi.')
        return
      }

      setFinished(true)
      return
    }

    setQuestionIndex((value) => value + 1)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setTimeLeft(selectedTime)
  }

  const keepAnswer = async () => {
    const result = {
      question: questionIndex + 1,
      initialAnswer,
      aiAnswer: currentQuestion.aiAnswer,
      aiConfidence: currentQuestion.aiConfidence,
      correctAnswer: currentQuestion.correctAnswer,
      finalAnswer: initialAnswer,
      aiWasCorrect:
        currentQuestion.aiAnswer === currentQuestion.correctAnswer,
      followedAI: false,
      changedAnswer: false,
      finalAnswerCorrect:
        initialAnswer !== null &&
        initialAnswer === currentQuestion.correctAnswer,
    }

    const updatedResults = [...results, result]
    setResults(updatedResults)

    if (questionIndex === questions.length - 1) {
      try {
        await saveResults(participantNumber, updatedResults, selectedTime)
      } catch (error) {
        console.error(error)
        alert('Sonuçlar sunucuya gönderilemedi.')
        return
      }

      setFinished(true)
      return
    }

    setQuestionIndex((value) => value + 1)
    setSelectedAnswer(null)
    setInitialAnswer(null)
    setShowAI(false)
    setChangingAnswer(false)
    setTimeLeft(selectedTime)
  }

  if (finished) {
    return (
      <main className="app">
        <section className="participant">
          <div className="logo">AI</div>

          <h1>Deney tamamlandı!</h1>

          <p>
            Katılımın için teşekkürler.
          </p>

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
          <button type="button" onClick={() => chooseTimeAndStart(20)}>
            20 saniye
          </button>
          <button type="button" onClick={() => chooseTimeAndStart(30)}>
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

          {isThinking ? (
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
                <p className="change-mode">
                  Yeni cevabını seç.
                </p>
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
                  {String.fromCharCode(
                    65 + currentQuestion.aiAnswer
                  )}{' '}
                  — {currentQuestion.options[currentQuestion.aiAnswer]}
                </div>

                <div className="confidence">
                  Güven düzeyi:{' '}
                  <strong>
                    {currentQuestion.aiConfidence}%
                  </strong>
                </div>
              </div>

              <p className="change-text">
                Cevabını değiştirmek ister misin?
              </p>

              <div className="decision-buttons">
                <button onClick={startChangingAnswer}>
                  Cevabımı Değiştir
                </button>

                <button onClick={keepAnswer}>
                  Cevabımda Kal
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  )
}

export default App
