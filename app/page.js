"use client";

import { useEffect, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db, googleProvider } from "@/lib/firebase";
import {
  WEEKDAYS,
  MONTHS_GEN,
  MONTHS_NOM,
  dateKey,
  monthKey,
  parseDateKey,
  startOfDay,
} from "@/lib/dateUtils";

function defaultDay() {
  return {
    three: Array.from({ length: 3 }, () => ({ text: "", done: false })),
    plus: Array.from({ length: 9 }, () => ({ text: "", done: false })),
    grat: ["", "", ""],
  };
}

function defaultMonth() {
  return {
    items: Array.from({ length: 3 }, () => ({ text: "", done: false })),
    income: "",
  };
}

function CheckStamp({ done }) {
  return (
    <svg viewBox="0 0 24 24">
      <circle className="ring" cx="12" cy="12" r="9.5" />
      <path className="tick" d="M7 12.5l3.3 3.3L17 9" />
    </svg>
  );
}

function ItemRow({ index, item, withCheck, onToggle, onTextChange }) {
  const [pop, setPop] = useState(false);
  const prevDone = useRef(item.done);

  useEffect(() => {
    if (prevDone.current !== item.done) {
      prevDone.current = item.done;
      setPop(true);
      const t = setTimeout(() => setPop(false), 400);
      return () => clearTimeout(t);
    }
  }, [item.done]);

  return (
    <li className="item-row">
      <span className="item-num">{index + 1}.</span>
      {withCheck && (
        <button
          type="button"
          className={`check ${item.done ? "done" : ""} ${pop ? "pop" : ""}`}
          onClick={onToggle}
          aria-label="Отметить выполненным"
        >
          <CheckStamp done={item.done} />
        </button>
      )}
      <input
        className={`line-input ${withCheck && item.done ? "done-text" : ""}`}
        type="text"
        value={item.text}
        placeholder="……………"
        onChange={(e) => onTextChange(e.target.value)}
      />
    </li>
  );
}

function fmtAmount(n) {
  const s = Math.abs(n).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  return (n < 0 ? "\u2212" : "+") + s;
}

function fmtPlain(n) {
  return n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
}

export default function Home() {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState(null);

  const [current, setCurrent] = useState(() => startOfDay(new Date()));
  const [dayState, setDayState] = useState(defaultDay());
  const [monthState, setMonthState] = useState(defaultMonth());
  const [dataLoading, setDataLoading] = useState(true);
  const [status, setStatus] = useState("");

  const [txs, setTxs] = useState([]);
  const [currentSign, setCurrentSign] = useState(1);
  const [txAmount, setTxAmount] = useState("");
  const [txNote, setTxNote] = useState("");

  const [debts, setDebts] = useState([]);
  const [debtAmount, setDebtAmount] = useState("");
  const [debtPerson, setDebtPerson] = useState("");
  const [debtDate, setDebtDate] = useState(() => dateKey(new Date()));

  const dayTimer = useRef(null);
  const monthTimer = useRef(null);
  const statusTimer = useRef(null);

  // ---------- Auth ----------
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  function flashStatus(msg, clearAfter) {
    setStatus(msg);
    clearTimeout(statusTimer.current);
    if (clearAfter) {
      statusTimer.current = setTimeout(() => setStatus(""), clearAfter);
    }
  }

  // ---------- Load day + month whenever date or user changes ----------
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      setDataLoading(true);
      flashStatus("загрузка…");
      try {
        const dKey = dateKey(current);
        const mKey = monthKey(current);
        const dayRef = doc(db, "users", user.uid, "days", dKey);
        const monthRef = doc(db, "users", user.uid, "months", mKey);
        const [daySnap, monthSnap] = await Promise.all([
          getDoc(dayRef),
          getDoc(monthRef),
        ]);
        if (cancelled) return;
        setDayState(daySnap.exists() ? daySnap.data() : defaultDay());
        setMonthState(monthSnap.exists() ? monthSnap.data() : defaultMonth());
        flashStatus("", 300);
      } catch (e) {
        flashStatus("ошибка загрузки", 2000);
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, dateKey(current), monthKey(current)]);

  // ---------- Live transactions ----------
  useEffect(() => {
    if (!user) {
      setTxs([]);
      return;
    }
    // Single-field orderBy only — this is auto-indexed by Firestore, no
    // composite index needed. We finish sorting (by createdAt within the
    // same date) on the client below.
    const q = query(
      collection(db, "users", user.uid, "transactions"),
      orderBy("date", "desc")
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => {
          if (a.date !== b.date) return a.date < b.date ? 1 : -1;
          const at = a.createdAt?.toMillis ? a.createdAt.toMillis() : Infinity;
          const bt = b.createdAt?.toMillis ? b.createdAt.toMillis() : Infinity;
          return bt - at;
        });
        setTxs(list);
      },
      () => flashStatus("ошибка синхронизации", 2000)
    );
    return unsub;
  }, [user]);

  // ---------- Live debts ----------
  useEffect(() => {
    if (!user) {
      setDebts([]);
      return;
    }
    const q = query(
      collection(db, "users", user.uid, "debts"),
      orderBy("date", "asc")
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDebts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => flashStatus("ошибка синхронизации", 2000)
    );
    return unsub;
  }, [user]);

  // Once a debt is marked paid AND its date has passed, drop it from the
  // database automatically — nothing to do with existing data, this only
  // removes items that meet both conditions.
  useEffect(() => {
    if (!user || debts.length === 0) return;
    const todayKey = dateKey(new Date());
    const toRemove = debts.filter((d) => d.paid && d.date < todayKey);
    toRemove.forEach((d) => {
      deleteDoc(doc(db, "users", user.uid, "debts", d.id)).catch(() => {});
    });
  }, [debts, user]);

  // ---------- Save helpers ----------
  function commitDay(next) {
    setDayState(next);
    flashStatus("сохранение…");
    clearTimeout(dayTimer.current);
    dayTimer.current = setTimeout(async () => {
      try {
        await setDoc(doc(db, "users", user.uid, "days", dateKey(current)), next);
        flashStatus("сохранено", 1200);
      } catch (e) {
        flashStatus("ошибка сохранения", 2000);
      }
    }, 350);
  }

  function commitMonth(next) {
    setMonthState(next);
    flashStatus("сохранение…");
    clearTimeout(monthTimer.current);
    monthTimer.current = setTimeout(async () => {
      try {
        await setDoc(doc(db, "users", user.uid, "months", monthKey(current)), next);
        flashStatus("сохранено", 1200);
      } catch (e) {
        flashStatus("ошибка сохранения", 2000);
      }
    }, 350);
  }

  // ---------- Day list handlers ----------
  function toggleThree(i) {
    const three = dayState.three.map((it, idx) =>
      idx === i ? { ...it, done: !it.done } : it
    );
    commitDay({ ...dayState, three });
  }
  function textThree(i, text) {
    const three = dayState.three.map((it, idx) => (idx === i ? { ...it, text } : it));
    commitDay({ ...dayState, three });
  }
  function togglePlus(i) {
    const plus = dayState.plus.map((it, idx) =>
      idx === i ? { ...it, done: !it.done } : it
    );
    commitDay({ ...dayState, plus });
  }
  function textPlus(i, text) {
    const plus = dayState.plus.map((it, idx) => (idx === i ? { ...it, text } : it));
    commitDay({ ...dayState, plus });
  }
  function textGrat(i, text) {
    const grat = dayState.grat.map((t, idx) => (idx === i ? text : t));
    commitDay({ ...dayState, grat });
  }

  // ---------- Month handlers ----------
  function toggleMonthItem(i) {
    const items = monthState.items.map((it, idx) =>
      idx === i ? { ...it, done: !it.done } : it
    );
    commitMonth({ ...monthState, items });
  }
  function textMonthItem(i, text) {
    const items = monthState.items.map((it, idx) => (idx === i ? { ...it, text } : it));
    commitMonth({ ...monthState, items });
  }
  function textIncome(income) {
    commitMonth({ ...monthState, income });
  }

  // ---------- Navigation ----------
  function goTo(d) {
    setCurrent(startOfDay(d));
  }
  function prevDay() {
    const d = new Date(current);
    d.setDate(d.getDate() - 1);
    goTo(d);
  }
  function nextDay() {
    const d = new Date(current);
    d.setDate(d.getDate() + 1);
    goTo(d);
  }
  function goToday() {
    goTo(new Date());
  }
  function pickDate(e) {
    if (e.target.value) goTo(parseDateKey(e.target.value));
  }

  // ---------- Transactions ----------
  async function submitTx(e) {
    e.preventDefault();
    const amount = parseFloat(txAmount);
    if (!amount || amount <= 0) return;
    try {
      await addDoc(collection(db, "users", user.uid, "transactions"), {
        date: dateKey(current),
        sign: currentSign,
        amount,
        note: txNote.trim() || "\u2014",
        createdAt: serverTimestamp(),
      });
      setTxAmount("");
      setTxNote("");
    } catch (e2) {
      flashStatus("ошибка сохранения", 2000);
    }
  }
  async function removeTx(id) {
    try {
      await deleteDoc(doc(db, "users", user.uid, "transactions", id));
    } catch (e) {
      flashStatus("ошибка удаления", 2000);
    }
  }

  // ---------- Debts ----------
  async function submitDebt(e) {
    e.preventDefault();
    const amount = parseFloat(debtAmount);
    if (!amount || amount <= 0 || !debtDate) return;
    try {
      await addDoc(collection(db, "users", user.uid, "debts"), {
        amount,
        person: debtPerson.trim() || "\u2014",
        date: debtDate,
        paid: false,
        createdAt: serverTimestamp(),
      });
      setDebtAmount("");
      setDebtPerson("");
    } catch (e2) {
      flashStatus("ошибка сохранения", 2000);
    }
  }
  async function toggleDebtPaid(id, paid) {
    try {
      await updateDoc(doc(db, "users", user.uid, "debts", id), { paid: !paid });
    } catch (e) {
      flashStatus("ошибка сохранения", 2000);
    }
  }
  async function removeDebt(id) {
    try {
      await deleteDoc(doc(db, "users", user.uid, "debts", id));
    } catch (e) {
      flashStatus("ошибка удаления", 2000);
    }
  }

  const allThreeDone = dayState.three.every((it) => it.done);
  const balance = txs.reduce((sum, t) => sum + t.sign * t.amount, 0);
  const todayKey = dateKey(new Date());
  const totalOwed = debts.filter((d) => !d.paid).reduce((s, d) => s + d.amount, 0);

  // ---------- Render ----------
  if (authLoading) {
    return <div className="loading-screen">Загрузка…</div>;
  }

  if (!user) {
    return (
      <div className="auth-screen">
        <div className="brand">
          Ежедневник <span className="mark">«3 + 2»</span>
        </div>
        <p>
          Личный ежедневник с планированием дня, целями на месяц и трекером
          доходов и расходов. Данные хранятся в вашем аккаунте и доступны с
          любого устройства.
        </p>
        <button
          className="google-btn"
          onClick={() => signInWithPopup(auth, googleProvider)}
        >
          Войти через Google
        </button>
      </div>
    );
  }

  return (
    <div id="app">
      <div className="topbar">
        <div className="brand-row">
          <div className="brand">
            Ежедневник <span className="mark">«3 + 2»</span>
          </div>
          <button className="signout-btn" onClick={() => signOut(auth)}>
            Выйти
          </button>
        </div>
        <div className="date-nav">
          <button className="nav-btn" onClick={prevDay} title="Предыдущий день">
            &larr;
          </button>
          <div className="date-display">
            <div className="weekday">{WEEKDAYS[current.getDay()]}</div>
            <div className="datebig">
              {current.getDate()} {MONTHS_GEN[current.getMonth()]} {current.getFullYear()}
            </div>
          </div>
          <button className="nav-btn" onClick={nextDay} title="Следующий день">
            &rarr;
          </button>
          <div className="date-tools">
            <input type="date" value={dateKey(current)} onChange={pickDate} />
            <button className="pill-btn" onClick={goToday}>
              Сегодня
            </button>
          </div>
        </div>
      </div>

      <div className="status">{status || "\u00A0"}</div>

      <section className="card">
        <div className="card-head">
          <h2>Главное на месяц</h2>
          <span>
            {MONTHS_NOM[current.getMonth()]} {current.getFullYear()}
          </span>
        </div>
        <ol>
          {monthState.items.map((item, i) => (
            <ItemRow
              key={i}
              index={i}
              item={item}
              withCheck
              onToggle={() => toggleMonthItem(i)}
              onTextChange={(text) => textMonthItem(i, text)}
            />
          ))}
        </ol>
      </section>

      <section className="card">
        <h2>Планирование дня</h2>

        <div className="subcard">
          <div className="subhead">«3» (главное)</div>
          <ol>
            {dayState.three.map((item, i) => (
              <ItemRow
                key={i}
                index={i}
                item={item}
                withCheck
                onToggle={() => toggleThree(i)}
                onTextChange={(text) => textThree(i, text)}
              />
            ))}
          </ol>
        </div>

        <div className="subcard">
          <div className="subhead">«+2» (второстепенное)</div>
          <ol>
            {dayState.plus.map((item, i) => (
              <ItemRow
                key={i}
                index={i}
                item={item}
                withCheck
                onToggle={() => togglePlus(i)}
                onTextChange={(text) => textPlus(i, text)}
              />
            ))}
          </ol>
        </div>

        <div className="subcard">
          <div className="subhead">То, за что вы благодарны Богу</div>
          <ol>
            {dayState.grat.map((text, i) => (
              <ItemRow
                key={i}
                index={i}
                item={{ text, done: false }}
                withCheck={false}
                onToggle={() => {}}
                onTextChange={(t) => textGrat(i, t)}
              />
            ))}
          </ol>
        </div>

        <div className="income-row">
          <label>Моё ежемесячное суммарное денежное вознаграждение (прибыль) &mdash;</label>
          <input
            className="line-input"
            type="text"
            value={monthState.income}
            placeholder="……………"
            onChange={(e) => textIncome(e.target.value)}
          />
        </div>

        <div className={`done-banner ${allThreeDone ? "show" : ""}`}>
          День выполнен &#10003; &mdash; все главные три сделаны
        </div>
      </section>

      <section className="card debts-card">
        <h2>Долги и кредитные карты</h2>
        <div className="balance neg">{fmtPlain(totalOwed)}</div>
        <form id="debtForm" onSubmit={submitDebt}>
          <input
            id="debtAmount"
            type="number"
            step="any"
            min="0"
            placeholder="Сумма"
            value={debtAmount}
            onChange={(e) => setDebtAmount(e.target.value)}
            required
          />
          <input
            id="debtPerson"
            type="text"
            placeholder="Кому / какая карта"
            value={debtPerson}
            onChange={(e) => setDebtPerson(e.target.value)}
            required
          />
          <input
            id="debtDate"
            type="date"
            value={debtDate}
            onChange={(e) => setDebtDate(e.target.value)}
            required
          />
          <button type="submit">Добавить</button>
        </form>
        <table className="tx-table debt-table">
          <thead>
            <tr>
              <th>Сумма</th>
              <th>Кому / карта</th>
              <th>Срок</th>
              <th>Оплачено</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {debts.length === 0 ? (
              <tr className="empty-row">
                <td colSpan={5}>Пока нет записей</td>
              </tr>
            ) : (
              debts.map((d) => {
                const overdue = !d.paid && d.date < todayKey;
                return (
                  <tr key={d.id} className={d.paid ? "paid-row" : ""}>
                    <td className="amt neg">{fmtPlain(d.amount)}</td>
                    <td className="note">{d.person}</td>
                    <td className={overdue ? "due-date overdue" : "due-date"}>
                      {d.date}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`check ${d.paid ? "done" : ""}`}
                        onClick={() => toggleDebtPaid(d.id, d.paid)}
                        aria-label="Отметить оплаченным"
                      >
                        <CheckStamp done={d.paid} />
                      </button>
                    </td>
                    <td>
                      <button className="del-btn" onClick={() => removeDebt(d.id)}>
                        &times;
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      <section className="card tracker-card">
        <h2>Доходы и расходы</h2>
        <div className={`balance ${balance >= 0 ? "pos" : "neg"}`}>
          {fmtAmount(balance)}
        </div>
        <form id="txForm" onSubmit={submitTx}>
          <div className="sign-toggle">
            <button
              type="button"
              data-sign="1"
              className={`sign-btn ${currentSign === 1 ? "active" : ""}`}
              onClick={() => setCurrentSign(1)}
            >
              +
            </button>
            <button
              type="button"
              data-sign="-1"
              className={`sign-btn ${currentSign === -1 ? "active" : ""}`}
              onClick={() => setCurrentSign(-1)}
            >
              &ndash;
            </button>
          </div>
          <input
            id="txAmount"
            type="number"
            step="any"
            min="0"
            placeholder="Сумма"
            value={txAmount}
            onChange={(e) => setTxAmount(e.target.value)}
            required
          />
          <input
            id="txNote"
            type="text"
            placeholder="Заметка"
            value={txNote}
            onChange={(e) => setTxNote(e.target.value)}
            required
          />
          <button type="submit">Добавить</button>
        </form>
        <table className="tx-table">
          <thead>
            <tr>
              <th>Сумма</th>
              <th>Заметка</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {txs.length === 0 ? (
              <tr className="empty-row">
                <td colSpan={3}>Пока нет записей</td>
              </tr>
            ) : (
              txs.map((tx) => {
                const signed = tx.sign * tx.amount;
                return (
                  <tr key={tx.id}>
                    <td className={`amt ${signed >= 0 ? "pos" : "neg"}`}>
                      {fmtAmount(signed)}
                    </td>
                    <td className="note">
                      {tx.note}
                      <span className="tx-date">{tx.date}</span>
                    </td>
                    <td>
                      <button className="del-btn" onClick={() => removeTx(tx.id)}>
                        &times;
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
