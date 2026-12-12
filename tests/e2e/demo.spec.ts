import { expect, test, type Page } from "@playwright/test";

// お試しモードで「報告 → 承認 → G が増える → 交換 → 渡す」の一連の流れを、スマホ画面で確かめる

const KIDS = ["ルリ", "レイ", "リツ"];

async function switchTo(page: Page, name: string) {
  await page.getByRole("group", { name: "使う人" }).getByRole("button", { name: new RegExp(name) }).click();
  // 子どもは開くたびにタイトル画面が出る
  if (KIDS.includes(name)) await page.getByRole("button", { name: "冒険に出る" }).click();
}

const gold = (page: Page) => page.locator(".card .gold b");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "最初に戻す" }).click();
});

test("子どもの報告を親が承認すると G が増える", async ({ page }) => {
  await switchTo(page, "レイ");
  await expect(gold(page)).toHaveText("620");
  await page.getByRole("tab", { name: "依頼掲示板" }).click();
  const card = page.locator(".quest", { hasText: "お風呂そうじ" });
  await card.getByRole("button", { name: "達成を報告する" }).click();
  await expect(page.getByRole("status")).toContainText("報告しました");
  await expect(card).toContainText("今日はもう1回報告しました");

  await switchTo(page, "母");
  await expect(page.getByRole("tab", { name: /承認/ })).toContainText("承認");
  const item = page.locator(".approve", { hasText: "レイ：お風呂そうじ" });
  await item.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByRole("status")).toContainText("レイに 30 G を付与しました");

  await switchTo(page, "レイ");
  await expect(gold(page)).toHaveText("650");
  await page.getByRole("tab", { name: "冒険の記録" }).click();
  await expect(page.locator(".log", { hasText: "お風呂そうじ" }).first()).toContainText("ギルドの受付が承認");
});

test("親は承認を取り消せる（押し間違い・テスト用）", async ({ page }) => {
  await switchTo(page, "レイ");
  await page.getByRole("tab", { name: "依頼掲示板" }).click();
  await page.locator(".quest", { hasText: "お風呂そうじ" }).getByRole("button", { name: "達成を報告する" }).click();
  await switchTo(page, "母");
  await page.locator(".approve", { hasText: "レイ：お風呂そうじ" }).getByRole("button", { name: "承認する" }).click();
  await expect(page.getByRole("status")).toContainText("レイに 30 G を付与しました");

  await page.getByRole("tab", { name: "冒険者" }).click();
  await page.getByRole("button", { name: "レイの「お風呂そうじ」の承認を取り消す" }).first().click();
  await page.getByLabel(/理由/).fill("テスト");
  await page.getByRole("dialog").getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByRole("status")).toContainText("レイの 30 G を取り消しました");

  await switchTo(page, "レイ");
  await expect(gold(page)).toHaveText("620");
  await page.getByRole("tab", { name: "冒険の記録" }).click();
  await expect(page.locator(".log", { hasText: "お風呂そうじ" }).first()).toContainText("承認取り消し：テスト");
});

test("差し戻すとコメントが子どもの記録に残る", async ({ page }) => {
  await switchTo(page, "父");
  const item = page.locator(".approve", { hasText: "リツ：朝の支度を自分で" });
  await item.getByRole("button", { name: "差し戻す" }).click();
  await page.getByRole("button", { name: "まだ終わってないよ" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "差し戻す" }).click();

  await switchTo(page, "リツ");
  await page.getByRole("tab", { name: "冒険の記録" }).click();
  await expect(page.locator(".log", { hasText: "朝の支度を自分で" })).toContainText("まだ終わってないよ");
});

test("交換は申請で予約され、親が渡すと確定する", async ({ page }) => {
  await switchTo(page, "リツ");
  await page.getByRole("tab", { name: "交換所" }).click();
  await expect(page.locator(".sec", { hasText: "使える G" })).toContainText("使える G：310");
  await page.locator(".item", { hasText: "好きなおやつ1つ" }).getByRole("button", { name: "交換を申請" }).click();
  await expect(page.locator(".sec", { hasText: "使える G" })).toContainText("使える G：210");
  await expect(page.locator(".item", { hasText: "好きな本を1冊" })).toContainText("あと 590 G");

  await switchTo(page, "母");
  await page.locator(".approve", { hasText: "リツ：好きなおやつ1つ" }).getByRole("button", { name: "渡した" }).click();

  await switchTo(page, "リツ");
  await expect(gold(page)).toHaveText("210");
});

test("緊急クエストは先着1名", async ({ page }) => {
  await switchTo(page, "ルリ");
  await page.getByRole("button", { name: "達成したので報告する" }).click();
  await switchTo(page, "レイ");
  await expect(page.locator(".urgent")).toContainText("ルリが受注・承認待ち");
  await expect(page.getByRole("button", { name: "達成したので報告する" })).toHaveCount(0);

  await switchTo(page, "母");
  await page.locator(".approve", { hasText: "【緊急】" }).getByRole("button", { name: "承認する" }).click();
  await switchTo(page, "ルリ");
  await expect(gold(page)).toHaveText("1,300");
});

test("親が「運動」のクエストを追加すると子どもの掲示板の運動の欄に出る", async ({ page }) => {
  await switchTo(page, "父");
  await page.getByRole("tab", { name: "設定" }).click();
  await page.getByRole("button", { name: "クエストを追加" }).click();
  await page.getByLabel("クエスト名").fill("縄跳び100回");
  await page.getByRole("group", { name: "種類" }).getByRole("button", { name: "運動" }).click();
  await page.getByLabel("報酬（G）").fill("15");
  await page.getByRole("button", { name: "保存する" }).click();

  await switchTo(page, "リツ");
  await page.getByRole("tab", { name: "依頼掲示板" }).click();
  const sports = page.locator(".stack", { has: page.getByText("運動の依頼") });
  await expect(sports.locator(".quest", { hasText: "縄跳び100回" })).toContainText("15 G");
  await expect(page.getByText("生活の依頼")).toHaveCount(0);
});

test("子どもが開くとギルドのタイトル画面が出て、親が登録したキャラ画像が使われる", async ({ page }) => {
  await page.getByRole("group", { name: "使う人" }).getByRole("button", { name: /レイ/ }).click();
  const title = page.getByRole("region", { name: "タイトル画面" });
  await expect(title).toContainText("おうちギルド");
  await expect(title.getByRole("img", { name: "ギルドマスター（画像未設定）" })).toBeVisible();
  await expect(title.getByRole("status")).not.toBeEmpty();

  await switchTo(page, "父");
  await page.getByRole("tab", { name: "設定" }).click();
  // 1x1 の PNG を「画像を選ぶ」に渡す
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.getByLabel("ギルドマスターの画像を選ぶ").setInputFiles({ name: "papa.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("status")).toContainText("ギルドマスターの画像を変えました");

  await page.getByRole("group", { name: "使う人" }).getByRole("button", { name: /レイ/ }).click();
  await expect(title.getByRole("img", { name: "ギルドマスター", exact: true })).toBeVisible();
  await title.getByRole("button", { name: "冒険に出る" }).click();
  await expect(gold(page)).toHaveText("620");
});

test("3人のパーティ金庫に貯金し、みんなのごほうびを金庫から交換できる", async ({ page }) => {
  // 親が「みんなのごほうび」を追加
  await switchTo(page, "父");
  await page.getByRole("tab", { name: "設定" }).click();
  await page.getByRole("button", { name: "ごほうびを追加" }).click();
  await page.getByLabel("ごほうび名").fill("みんなでボウリング");
  await page.getByLabel("必要 G").fill("2000");
  await page.getByLabel(/みんなのごほうび/).check();
  await page.getByRole("button", { name: "保存する" }).click();

  // ルリが 500 G を貯金申請 → 親が承認
  await switchTo(page, "ルリ");
  await page.getByRole("tab", { name: "交換所" }).click();
  const vault = page.getByRole("region", { name: "パーティ金庫" });
  await expect(vault).toContainText("1,800");
  await expect(page.locator(".item", { hasText: "みんなでボウリング" })).toContainText("金庫にあと 200 G");
  await page.getByRole("button", { name: "金庫に貯金する" }).click();
  await page.getByLabel(/貯金する G/).fill("500");
  await expect(page.getByRole("dialog")).toContainText("自分に戻すことはできません");
  await page.getByRole("dialog").getByRole("button", { name: "500 G を金庫に入れる" }).click();
  await expect(page.getByRole("status")).toContainText("貯金を申請しました");
  await expect(page.locator(".sec", { hasText: "交換所" })).toContainText("使える G：740");

  await switchTo(page, "母");
  await page.locator(".approve", { hasText: "パーティ金庫への貯金" }).getByRole("button", { name: "承認する" }).click();
  await expect(page.getByRole("status")).toContainText("ルリの 500 G を金庫に入れました");

  // レイが金庫からボウリングを申請 → 親が渡す
  await switchTo(page, "レイ");
  await page.getByRole("tab", { name: "交換所" }).click();
  await expect(vault).toContainText("2,300");
  await expect(vault.locator(".vault-who li", { hasText: "ルリ" })).toContainText("1,500 G");
  await page.locator(".item", { hasText: "みんなでボウリング" }).getByRole("button", { name: "金庫から交換を申請" }).click();
  await switchTo(page, "父");
  await page.locator(".approve", { hasText: "みんなでボウリング" }).getByRole("button", { name: "渡した" }).click();
  await expect(page.getByRole("status")).toContainText("パーティ金庫から「みんなでボウリング」を交換しました");
  await page.getByRole("tab", { name: "冒険者" }).click();
  await expect(page.getByRole("region", { name: "パーティ金庫" })).toContainText("300");
});

test("親が借金を設定し、子どもが G で返済して、親が受け取ると借金が減る", async ({ page }) => {
  // 親がルリの借金を設定（子どもごとに別々）
  await switchTo(page, "父");
  await page.getByRole("tab", { name: "冒険者" }).click();
  const ruriDebt = page.getByRole("region", { name: "ルリの借金" });
  await expect(ruriDebt).toContainText("借金はありません");
  await expect(page.getByRole("region", { name: "レイの借金" })).toContainText("700");
  await ruriDebt.getByRole("button", { name: "借金を設定する" }).click();
  await page.getByLabel("残りの借金（G）").fill("300");
  await page.getByLabel(/何の借金/).fill("ゲームの前借り");
  await page.getByRole("dialog").getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("status")).toContainText("ルリの借金を残り 300 G にしました");
  await expect(ruriDebt).toContainText("300");

  // ルリは交換所から 100 G 返す
  await switchTo(page, "ルリ");
  await page.getByRole("tab", { name: "交換所" }).click();
  const mine = page.getByRole("region", { name: "ルリの借金" });
  await expect(mine).toContainText("ゲームの前借り");
  await expect(page.getByRole("region", { name: "レイの借金" })).toHaveCount(0);
  await mine.getByRole("button", { name: "借金を返す" }).click();
  await page.getByLabel(/返す G/).fill("100");
  await page.getByRole("dialog").getByRole("button", { name: "100 G を返す" }).click();
  await expect(page.getByRole("status")).toContainText("返済を申請しました");
  await expect(mine).toContainText("100 G を返済の申請中");
  await expect(page.locator(".sec", { hasText: "交換所" })).toContainText("使える G：1,140");

  // 母が受け取る → 残り 200 G
  await switchTo(page, "母");
  await page.locator(".approve", { hasText: "借金の返済" }).getByRole("button", { name: "受け取った" }).click();
  await expect(page.getByRole("status")).toContainText("ルリから 100 G の返済を受け取りました");
  await switchTo(page, "ルリ");
  await page.getByRole("tab", { name: "交換所" }).click();
  await expect(mine.locator(".debt-left")).toContainText("200");

  // 子どもは借金の額を変えられない（ボタンが無い）
  await expect(mine.getByRole("button", { name: /借金を(設定|変更)/ })).toHaveCount(0);
});

test("画面が横にはみ出さない", async ({ page }) => {
  for (const name of ["ルリ", "レイ", "母"]) {
    await switchTo(page, name);
    const tabs = page.getByRole("tab");
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  }
});
