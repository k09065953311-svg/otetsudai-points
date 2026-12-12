import { describe, expect, it } from "vitest";
import {
  applyMutations,
  approve,
  availableCoins,
  debtLeftToRequest,
  debtOf,
  debtRemaining,
  giveBonus,
  GuildError,
  issueUrgent,
  normalizeQuest,
  rankOf,
  reportQuest,
  requestDeposit,
  requestExchange,
  requestRepay,
  requestVaultExchange,
  revoke,
  saveQuest,
  sendBack,
  setDebt,
  takeUrgent,
  vaultAvailable,
  vaultOf,
  weekStart
} from "./rules";
import { initialFamily } from "./seed";
import type { FamilyState, Quest } from "./types";

const NOW = new Date(2026, 9, 29, 18, 0).getTime(); // 2026-10-29(木) 18:00
let n = 0;
const id = () => `t${++n}`;
const run = (s: FamilyState, muts: ReturnType<typeof reportQuest>) => applyMutations(s, muts);
const coins = (s: FamilyState, pid: string) => s.profiles.find((p) => p.id === pid)!;

function withCoins(pid: string, value: number): FamilyState {
  const s = initialFamily();
  const p = s.profiles.find((x) => x.id === pid)!;
  p.coins = value;
  p.total = value;
  return s;
}

describe("ランク", () => {
  it("累計 G でランクが決まる", () => {
    expect(rankOf(0).rank).toBe("F");
    expect(rankOf(499).rank).toBe("F");
    expect(rankOf(500).rank).toBe("E");
    expect(rankOf(3880)).toMatchObject({ rank: "C", next: "B", toNext: 2120 });
    expect(rankOf(25000)).toMatchObject({ rank: "S", next: null, progress: 1 });
  });
});

describe("クエストの報告と承認", () => {
  it("報告しただけでは G は増えず、親が承認すると増える", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "rei", "q-bath", NOW, "e1"));
    expect(coins(s, "rei").coins).toBe(0);
    expect(s.entries[0].status).toBe("wait");

    s = run(s, approve(s, "e1", "mama", NOW + 1000));
    expect(coins(s, "rei")).toMatchObject({ coins: 30, total: 30 });
    expect(s.entries[0]).toMatchObject({ status: "ok", decidedBy: "mama" });
  });

  it("同じ記録を2回承認できない（2人の親が同時に押しても二重にならない）", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "rei", "q-bath", NOW, "e1"));
    s = run(s, approve(s, "e1", "mama", NOW));
    expect(() => approve(s, "e1", "papa", NOW)).toThrow(GuildError);
  });

  it("差し戻すと G は動かず、コメントが残る", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "ritsu", "q-laundry", NOW, "e1"));
    s = run(s, sendBack(s, "e1", "papa", "タオルの角をそろえよう", NOW));
    expect(coins(s, "ritsu").coins).toBe(0);
    expect(s.entries[0]).toMatchObject({ status: "back", comment: "タオルの角をそろえよう" });
  });

  it("1日の回数上限を超えて報告できない。差し戻しは回数に数えない", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "ruri", "q-bath", NOW, "e1"));
    expect(() => reportQuest(s, "ruri", "q-bath", NOW + 1, "e2")).toThrow("今日はもう1回");
    s = run(s, sendBack(s, "e1", "mama", "", NOW));
    expect(() => reportQuest(s, "ruri", "q-bath", NOW + 2, "e3")).not.toThrow();
  });

  it("日付が変わればまた報告できる", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "ruri", "q-bath", NOW, "e1"));
    const tomorrow = new Date(2026, 9, 30, 7, 0).getTime();
    expect(() => reportQuest(s, "ruri", "q-bath", tomorrow, "e2")).not.toThrow();
  });

  it("上限なしのクエストは何回でも報告できる", () => {
    let s = initialFamily();
    for (let i = 0; i < 5; i++) s = run(s, reportQuest(s, "rei", "q-book", NOW + i, id()));
    expect(s.entries).toHaveLength(5);
  });

  it("その子に見せていないクエストは報告できない", () => {
    let s = initialFamily();
    s = { ...s, quests: s.quests.map((q) => (q.id === "q-trash" ? { ...q, visibleTo: ["ruri"] } : q)) };
    expect(() => reportQuest(s, "ritsu", "q-trash", NOW, "e1")).toThrow(GuildError);
    expect(() => reportQuest(s, "ruri", "q-trash", NOW, "e1")).not.toThrow();
  });

  it("子どもは承認できず、親はクエスト報告できない", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "rei", "q-bath", NOW, "e1"));
    expect(() => approve(s, "e1", "ruri", NOW)).toThrow("親のアカウント");
    expect(() => reportQuest(s, "papa", "q-bath", NOW, "e2")).toThrow("子どものアカウント");
  });
});

describe("ごほうびの交換", () => {
  it("申請すると G が予約され、親が渡すと確定して減る", () => {
    let s = withCoins("ruri", 120);
    s = run(s, requestExchange(s, "ruri", "r-snack", NOW, "x1"));
    expect(coins(s, "ruri").coins).toBe(120);
    expect(availableCoins(s, "ruri")).toBe(20);

    s = run(s, approve(s, "x1", "papa", NOW));
    expect(coins(s, "ruri")).toMatchObject({ coins: 20, total: 120 });
    expect(availableCoins(s, "ruri")).toBe(20);
  });

  it("予約分を含めて G が足りないと申請できない（二重使用の防止）", () => {
    let s = withCoins("ruri", 120);
    s = run(s, requestExchange(s, "ruri", "r-snack", NOW, "x1"));
    expect(() => requestExchange(s, "ruri", "r-snack", NOW, "x2")).toThrow("あと 80 G");
  });

  it("キャンセルすると予約が外れて G が戻る", () => {
    let s = withCoins("ruri", 120);
    s = run(s, requestExchange(s, "ruri", "r-snack", NOW, "x1"));
    s = run(s, sendBack(s, "x1", "mama", "今回は見送り", NOW));
    expect(availableCoins(s, "ruri")).toBe(120);
  });

  it("週の回数上限を守り、次の月曜からまた交換できる", () => {
    let s = withCoins("rei", 1000);
    for (let i = 0; i < 3; i++) s = run(s, requestExchange(s, "rei", "r-game", NOW + i, id()));
    expect(() => requestExchange(s, "rei", "r-game", NOW + 9, "x9")).toThrow("今週はもう3回");
    const nextMonday = weekStart(NOW) + 7 * 24 * 3600_000 + 3600_000;
    expect(() => requestExchange(s, "rei", "r-game", nextMonday, "x10")).not.toThrow();
  });

  it("週の始まりは月曜", () => {
    expect(new Date(weekStart(NOW)).getDay()).toBe(1);
    expect(new Date(weekStart(new Date(2026, 10, 1, 12).getTime())).getDate()).toBe(26); // 11/1(日) → 10/26(月)
  });
});

describe("緊急クエスト", () => {
  it("先着1名だけ受注でき、承認で報酬が入って終了する", () => {
    let s = initialFamily();
    s = run(s, issueUrgent(s, "mama", "玄関をピカピカに", 60, 60, NOW, "u1"));
    s = run(s, takeUrgent(s, "ritsu", NOW + 1000, "e1"));
    expect(() => takeUrgent(s, "rei", NOW + 2000, "e2")).toThrow("先に受注");

    s = run(s, approve(s, "e1", "mama", NOW + 5000));
    expect(coins(s, "ritsu").coins).toBe(60);
    expect(s.urgent?.done).toBe(true);
  });

  it("時間切れになると受注できない", () => {
    let s = initialFamily();
    s = run(s, issueUrgent(s, "papa", "靴をそろえよ", 40, 30, NOW, "u1"));
    expect(() => takeUrgent(s, "rei", NOW + 31 * 60_000, "e1")).toThrow("時間切れ");
  });

  it("差し戻すと、ほかの子がまた受注できる", () => {
    let s = initialFamily();
    s = run(s, issueUrgent(s, "papa", "靴をそろえよ", 40, 30, NOW, "u1"));
    s = run(s, takeUrgent(s, "rei", NOW, "e1"));
    s = run(s, sendBack(s, "e1", "papa", "", NOW));
    expect(() => takeUrgent(s, "ruri", NOW + 1, "e2")).not.toThrow();
  });

  it("承認待ちの緊急クエストがある間は、次を発令できない", () => {
    let s = initialFamily();
    s = run(s, issueUrgent(s, "papa", "靴をそろえよ", 40, 30, NOW, "u1"));
    s = run(s, takeUrgent(s, "rei", NOW, "e1"));
    expect(() => issueUrgent(s, "mama", "次の依頼", 20, 30, NOW, "u2")).toThrow("承認がまだ");
  });
});

describe("ボーナス", () => {
  it("親だけが付けられ、すぐに G とランク用の累計が増える", () => {
    let s = initialFamily();
    s = run(s, giveBonus(s, "rei", "papa", 20, "妹に優しくした", NOW, "b1"));
    expect(coins(s, "rei")).toMatchObject({ coins: 20, total: 20 });
    expect(s.entries[0]).toMatchObject({ kind: "bonus", status: "ok", title: "ボーナス：妹に優しくした" });
    expect(() => giveBonus(s, "ruri", "rei", 20, "", NOW, "b2")).toThrow("親のアカウント");
    expect(() => giveBonus(s, "ruri", "papa", 0, "", NOW, "b3")).toThrow(GuildError);
  });
});

describe("承認の取り消し", () => {
  it("クエストの承認を取り消すと G と累計が元に戻り、記録は「取り消し」で残る", () => {
    let s = initialFamily();
    s = run(s, reportQuest(s, "rei", "q-dishes", NOW, "r1"));
    s = run(s, approve(s, "r1", "papa", NOW));
    const got = coins(s, "rei").coins;
    expect(got).toBeGreaterThan(0);
    s = run(s, revoke(s, "r1", "mama", "テスト", NOW + 1000));
    expect(coins(s, "rei")).toMatchObject({ coins: 0, total: 0 });
    const e = s.entries.find((x) => x.id === "r1")!;
    expect(e).toMatchObject({ status: "back", revokedAt: NOW + 1000, comment: "承認取り消し：テスト" });
    // 取り消した報告は今日の回数に数えない
    expect(() => reportQuest(s, "rei", "q-dishes", NOW + 2000, "r2")).not.toThrow();
  });

  it("交換の取り消しは払った G を返す（累計は変わらない）", () => {
    let s = withCoins("ruri", 1000);
    const reward = s.rewards[0];
    s = run(s, requestExchange(s, "ruri", reward.id, NOW, "x1"));
    s = run(s, approve(s, "x1", "papa", NOW));
    s = run(s, revoke(s, "x1", "papa", "", NOW));
    expect(coins(s, "ruri")).toMatchObject({ coins: 1000, total: 1000 });
  });

  it("もう使ってしまった G は取り消せない・承認待ちや取り消し済みも取り消せない", () => {
    let s = initialFamily();
    s = run(s, giveBonus(s, "ritsu", "papa", 50, "", NOW, "b1"));
    s.profiles.find((p) => p.id === "ritsu")!.coins = 10;
    expect(() => revoke(s, "b1", "papa", "", NOW)).toThrow(GuildError);
    s = run(s, reportQuest(s, "ritsu", "q-dishes", NOW, "w1"));
    expect(() => revoke(s, "w1", "papa", "", NOW)).toThrow(GuildError);
    expect(() => revoke(s, "b1", "ritsu", "", NOW)).toThrow(GuildError);
  });
});

describe("クエストの分類", () => {
  it("分類は手伝い・勉強・運動。昔の「生活」は手伝いとして扱う", () => {
    const old = { id: "q-old", title: "朝の支度", category: "生活", reward: 10, dailyLimit: 1, visibleTo: [] } as unknown as Quest;
    expect(normalizeQuest(old).category).toBe("手伝い");
    const s = initialFamily();
    expect(new Set(s.quests.map((q) => q.category))).toEqual(new Set(["手伝い", "勉強", "運動"]));
    expect(() => saveQuest(s, "papa", old)).toThrow(GuildError);
    expect(() => saveQuest(s, "papa", { ...old, category: "運動" })).not.toThrow();
  });
});

describe("パーティ金庫（3人の共同貯金）", () => {
  function family() {
    const s = initialFamily();
    for (const [pid, v] of [["ruri", 3000], ["rei", 2000], ["ritsu", 1500]] as const) {
      const p = s.profiles.find((x) => x.id === pid)!;
      p.coins = v;
      p.total = v;
    }
    return s;
  }
  const park = "r-themepark";

  it("貯金は申請で予約され、親の承認で金庫に入る。誰がいくら入れたか残る", () => {
    let s = family();
    s = run(s, requestDeposit(s, "ruri", 2500, NOW, "d1"));
    expect(availableCoins(s, "ruri")).toBe(500);
    expect(vaultOf(s).balance).toBe(0);
    s = run(s, approve(s, "d1", "papa", NOW));
    s = run(s, requestDeposit(s, "rei", 2000, NOW, "d2"));
    s = run(s, approve(s, "d2", "mama", NOW));
    expect(coins(s, "ruri")).toMatchObject({ coins: 500, total: 3000 });
    expect(vaultOf(s)).toEqual({ balance: 4500, deposits: { ruri: 2500, rei: 2000 } });
  });

  it("使える G より多くは貯金できない", () => {
    const s = family();
    expect(() => requestDeposit(s, "ritsu", 1501, NOW, "d1")).toThrow(GuildError);
    expect(() => requestDeposit(s, "ritsu", 0, NOW, "d1")).toThrow(GuildError);
  });

  it("みんなのごほうびは金庫からだけ交換でき、親が渡すと金庫から引かれる", () => {
    let s = family();
    expect(() => requestExchange(s, "ruri", park, NOW, "x0")).toThrow(GuildError);
    expect(() => requestVaultExchange(s, "ruri", park, NOW, "x1")).toThrow(/金庫にあと 6,000 G/);
    for (const [id, pid, v] of [["d1", "ruri", 3000], ["d2", "rei", 2000], ["d3", "ritsu", 1000]] as const) {
      s = run(s, requestDeposit(s, pid, v, NOW, id));
      s = run(s, approve(s, id, "papa", NOW));
    }
    s = run(s, requestVaultExchange(s, "ritsu", park, NOW, "x1"));
    expect(vaultAvailable(s)).toBe(0);
    expect(() => requestVaultExchange(s, "rei", park, NOW, "x2")).toThrow(GuildError);
    s = run(s, approve(s, "x1", "mama", NOW));
    expect(vaultOf(s).balance).toBe(0);
    // 入れた記録（誰がいくら）は残る
    expect(vaultOf(s).deposits).toEqual({ ruri: 3000, rei: 2000, ritsu: 1000 });
    // 個人の交換は金庫の G を使わない
    expect(() => requestVaultExchange(s, "rei", "r-snack", NOW, "x3")).toThrow(GuildError);
  });

  it("金庫から個人に出金する操作はなく、取り消しは親だけ・交換に使われた分は戻せない", () => {
    let s = family();
    s = run(s, requestDeposit(s, "rei", 1000, NOW, "d1"));
    s = run(s, approve(s, "d1", "papa", NOW));
    expect(() => revoke(s, "d1", "rei", "", NOW)).toThrow(GuildError);
    s = run(s, revoke(s, "d1", "papa", "押し間違い", NOW));
    expect(coins(s, "rei").coins).toBe(2000);
    expect(vaultOf(s)).toEqual({ balance: 0, deposits: { rei: 0 } });
  });
});

describe("借金（子ども1人ずつ）", () => {
  it("借金は親だけが設定でき、子ども1人ずつ別々に持つ", () => {
    let s = withCoins("rei", 1000);
    expect(() => setDebt(s, "rei", "rei", 500, "")).toThrow(GuildError);
    expect(() => setDebt(s, "papa", "mama", 500, "")).toThrow(GuildError);
    expect(() => setDebt(s, "papa", "rei", -1, "")).toThrow(GuildError);
    s = run(s, setDebt(s, "papa", "rei", 800, " ゲームの前借り "));
    s = run(s, setDebt(s, "mama", "ritsu", 200, ""));
    expect(debtOf(s, "rei")).toEqual({ amount: 800, repaid: 0, memo: "ゲームの前借り" });
    expect(debtRemaining(s, "ritsu")).toBe(200);
    expect(debtRemaining(s, "ruri")).toBe(0);
  });

  it("返済は申請で G が予約され、親が受け取ると借金が減る。累計（ランク）は減らない", () => {
    let s = withCoins("rei", 1000);
    s = run(s, setDebt(s, "papa", "rei", 800, ""));
    s = run(s, requestRepay(s, "rei", 300, NOW, "p1"));
    expect(availableCoins(s, "rei")).toBe(700);
    expect(debtRemaining(s, "rei")).toBe(800);
    expect(debtLeftToRequest(s, "rei")).toBe(500);
    s = run(s, approve(s, "p1", "mama", NOW));
    expect(coins(s, "rei")).toMatchObject({ coins: 700, total: 1000 });
    expect(debtOf(s, "rei")).toMatchObject({ amount: 800, repaid: 300 });
  });

  it("残りの借金・使える G より多くは返せない。借金が無ければ返せない", () => {
    let s = withCoins("rei", 1000);
    expect(() => requestRepay(s, "rei", 10, NOW, "p0")).toThrow(/借金はありません/);
    s = run(s, setDebt(s, "papa", "rei", 500, ""));
    expect(() => requestRepay(s, "rei", 501, NOW, "p1")).toThrow(GuildError);
    expect(() => requestRepay(s, "rei", 0, NOW, "p1")).toThrow(GuildError);
    s = run(s, requestRepay(s, "rei", 400, NOW, "p1"));
    expect(() => requestRepay(s, "rei", 101, NOW, "p2")).toThrow(/100 G/);
    const poor = run(withCoins("ritsu", 50), setDebt(withCoins("ritsu", 50), "papa", "ritsu", 500, ""));
    expect(() => requestRepay(poor, "ritsu", 60, NOW, "p3")).toThrow(/使える G が足りません/);
  });

  it("差し戻すと G は戻り借金は減らない。承認の取り消しで借金が元に戻る", () => {
    let s = withCoins("ruri", 600);
    s = run(s, setDebt(s, "papa", "ruri", 600, ""));
    s = run(s, requestRepay(s, "ruri", 200, NOW, "p1"));
    s = run(s, sendBack(s, "p1", "papa", "", NOW));
    expect(availableCoins(s, "ruri")).toBe(600);
    s = run(s, requestRepay(s, "ruri", 200, NOW, "p2"));
    s = run(s, approve(s, "p2", "papa", NOW));
    s = run(s, revoke(s, "p2", "papa", "押し間違い", NOW));
    expect(coins(s, "ruri").coins).toBe(600);
    expect(debtRemaining(s, "ruri")).toBe(600);
  });

  it("親は返し途中の借金を増やしたり減らしたりでき、返した額は残る。申請中の分より少なくはできない", () => {
    let s = withCoins("rei", 1000);
    s = run(s, setDebt(s, "papa", "rei", 800, "マンガ"));
    s = run(s, requestRepay(s, "rei", 300, NOW, "p1"));
    s = run(s, approve(s, "p1", "papa", NOW));
    s = run(s, setDebt(s, "papa", "rei", 1000, "マンガ＋ゲーム"));
    expect(debtOf(s, "rei")).toEqual({ amount: 1300, repaid: 300, memo: "マンガ＋ゲーム" });
    s = run(s, requestRepay(s, "rei", 200, NOW, "p2"));
    expect(() => setDebt(s, "papa", "rei", 100, "")).toThrow(/申請中/);
  });

  it("完済したあとに新しく貸すと、0から数え直す", () => {
    let s = withCoins("ritsu", 500);
    s = run(s, setDebt(s, "papa", "ritsu", 300, ""));
    s = run(s, requestRepay(s, "ritsu", 300, NOW, "p1"));
    s = run(s, approve(s, "p1", "papa", NOW));
    expect(debtRemaining(s, "ritsu")).toBe(0);
    expect(() => requestRepay(s, "ritsu", 1, NOW, "p2")).toThrow(GuildError);
    s = run(s, setDebt(s, "mama", "ritsu", 100, "おやつ"));
    expect(debtOf(s, "ritsu")).toEqual({ amount: 100, repaid: 0, memo: "おやつ" });
    // 数え直したあとは、前の借金の返済は取り消せない（借金がおかしくならないように）
    expect(() => revoke(s, "p1", "papa", "", NOW)).toThrow(GuildError);
  });
});
