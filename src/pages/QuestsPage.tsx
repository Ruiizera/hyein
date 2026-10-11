import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { claimDaily, claimQuest, fetchQuests, messageFromError } from '../lib/api.ts'
import { DAILY_DUST_MAX, DAILY_DUST_MIN, questPath, questRewardLabel, questTitle } from '../lib/game.ts'
import type { QuestBoard, QuestClaim } from '../types.ts'

export function QuestsPage() {
  const { cards, refresh } = useAlbum()
  const [board, setBoard] = useState<QuestBoard | null>(null)
  const [claim, setClaim] = useState<QuestClaim | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchQuests()
      .then((next) => {
        if (!cancelled) setBoard(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFromError(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function onClaim(questId: string) {
    setPendingId(questId)
    setError(null)
    try {
      const next = await claimQuest(questId)
      setClaim(next)
      setBoard(await fetchQuests())
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPendingId(null)
    }
  }

  const quests = board?.quests ?? null

  async function onDaily() {
    setPendingId('daily')
    setError(null)
    try {
      const next = await claimDaily()
      setClaim(next)
      setBoard(await fetchQuests())
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPendingId(null)
    }
  }

  const finished = quests !== null && quests.length > 0 && quests.every((quest) => quest.claimed) && board?.dailyClaimed === true
  const pull = claim?.pull

  return (
    <div className="page">
      <p className="eyebrow">Quests</p>
      <div className="page-head">
        <div>
          <h1>{finished ? 'Today’s quests are claimed.' : 'Three quests today.'}</h1>
          <p className="lede">
            The board picks three at random: work 3 times, answer trivia a few times, buy a market card, or buy a shop pack.
            A finished quest pays a card, 60–300 dust, or both. The daily pays {DAILY_DUST_MIN}–{DAILY_DUST_MAX} dust and a random card. Both reset at midnight UTC.
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {!board && !error ? <p className="lede">Checking the board…</p> : null}
      {claim && claim.dustGained > 0 ? <p className="notice">+{claim.dustGained} dust.</p> : null}
      {pull ? (
        <ol className="pulls">
          <li>
            <CardFace
              name={pull.name}
              groupName={pull.group_name}
              rarity={pull.rarity}
              accent={pull.accent}
              imageUrl={cards.find((card) => card.id === pull.card_id)?.image_url}
              badge={pull.duplicate ? 'Duplicate' : 'New'}
              tone={pull.duplicate ? 'dupe' : 'fresh'}
            />
          </li>
        </ol>
      ) : null}
      {board ? (
        <ul className="group-list">
          <li className="group-row" style={{ '--accent': '#e6cb8a' } as CSSProperties}>
            <div>
              <h2>Daily</h2>
              <p>
                {DAILY_DUST_MIN}–{DAILY_DUST_MAX} dust and a random 1★–4★ card
              </p>
            </div>
            {board.dailyClaimed ? (
              <button className="button secondary" type="button" disabled>
                Claimed
              </button>
            ) : (
              <button className="button" type="button" disabled={pendingId !== null} onClick={() => void onDaily()}>
                {pendingId === 'daily' ? 'Claiming…' : 'Claim daily'}
              </button>
            )}
          </li>
          {quests?.map((quest) => {
            const width = quest.goal === 0 ? 0 : Math.min(100, (quest.progress / quest.goal) * 100)
            const ready = quest.progress >= quest.goal && !quest.claimed
            return (
              <li key={quest.id} className="group-row" style={{ '--accent': '#c6a15b' } as CSSProperties}>
                <div>
                  <h2>{questTitle(quest.kind, quest.goal)}</h2>
                  <p>
                    {Math.min(quest.progress, quest.goal)}/{quest.goal} · {questRewardLabel(quest.reward)}
                  </p>
                  <div
                    className="meter"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={quest.goal}
                    aria-valuenow={Math.min(quest.progress, quest.goal)}
                    aria-label={questTitle(quest.kind, quest.goal)}
                  >
                    <span style={{ width: `${width}%` }} />
                  </div>
                </div>
                {quest.claimed ? (
                  <button className="button secondary" type="button" disabled>
                    Claimed
                  </button>
                ) : ready ? (
                  <button className="button" type="button" disabled={pendingId !== null} onClick={() => void onClaim(quest.id)}>
                    {pendingId === quest.id ? 'Claiming…' : 'Claim'}
                  </button>
                ) : (
                  <Link className="button secondary" to={questPath(quest.kind)}>
                    {quest.kind === 'work' ? 'Work' : quest.kind === 'trivia' ? 'Trivia' : 'Shop'}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
