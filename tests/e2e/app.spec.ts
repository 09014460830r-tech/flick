import { expect, test } from "@playwright/test";
import { addTask, carry, flick, holdAndDrag, login, memo, order, ready, settled, tab, taskByText, tasks } from "./helpers";

test.describe("起動", () => {
  test("読み込み中は全画面スケルトンを表示し、完了後に消える", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/me", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    const skeleton = page.getByTestId("skeleton");
    await expect(skeleton).toBeVisible();
    await expect(page.getByTestId("header-skeleton")).toBeVisible();
    // The skeleton fills the viewport below the memo field.
    const box = (await skeleton.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.y + box.height).toBeGreaterThan(viewport.height * 0.6);
    release();
    await ready(page);
    await expect(page.getByTestId("header-skeleton")).toHaveCount(0);
  });

  test("開いた瞬間にメモ欄へフォーカスされ、読み込み中でも入力できる", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/me", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await expect(memo(page)).toBeFocused();
    // Type immediately, while the skeleton is still showing.
    await page.keyboard.type("Buy milk");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("skeleton")).toBeVisible();
    release();
    await ready(page);
    await expect(taskByText(page, "Buy milk")).toHaveCount(1);
  });

  test("キャッチコピー等の余計な文言を表示しない", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    const text = (await page.locator("main").innerText()).replace(/\s+/g, "");
    // "メモ" is the memo field's label; everything else is a control or a count.
    expect(text).toBe("タスくんログインメモ今すぐ0次に0いつか0その他0完了0");
  });

  test("コンソールエラーが出ない", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      // 401 from /api/me is the expected signed-out probe.
      if (m.type() === "error" && !m.text().includes("401")) errors.push(m.text());
    });
    await login(page);
    await ready(page);
    await addTask(page, "check console");
    await flick(page, taskByText(page, "check console"), 220);
    await expect(tab(page, "完了")).toContainText("1");
    expect(errors).toEqual([]);
  });
});

test.describe("メモ入力", () => {
  test("Enterで追加され、欄が空になりフォーカスが残る", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await addTask(page, "企画書を書く");
    await expect(memo(page)).toHaveValue("");
    await expect(memo(page)).toBeFocused();
    await expect(taskByText(page, "企画書を書く")).toHaveAttribute("data-bucket", "now");
  });

  test("送信ボタンでも追加でき、空欄では押せない", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    const send = page.getByRole("button", { name: "追加" });
    await expect(send).toBeDisabled();
    await memo(page).fill("ボタンで追加");
    await send.click();
    await expect(taskByText(page, "ボタンで追加")).toHaveCount(1);
  });

  test("日本語変換確定のEnterでは送信しない", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await memo(page).fill("にほんご");
    await memo(page).evaluate((el) => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true, keyCode: 229 }));
    });
    await expect(memo(page)).toHaveValue("にほんご");
    await expect(tasks(page)).toHaveCount(0);
  });

  test("Shift+Enterで改行できる", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await memo(page).fill("一行目");
    await memo(page).press("Shift+Enter");
    await page.keyboard.type("二行目");
    await expect(memo(page)).toHaveValue("一行目\n二行目");
  });

  test("どこで打鍵してもメモ欄に入る", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await memo(page).blur();
    await page.getByRole("tablist").click();
    await expect(memo(page)).not.toBeFocused();
    await page.keyboard.type("abc");
    await expect(memo(page)).toBeFocused();
    await expect(memo(page)).toHaveValue("abc");
  });

  test("書きかけのメモはリロードしても残る", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await memo(page).fill("下書き");
    await page.reload();
    await expect(memo(page)).toHaveValue("下書き");
  });

  test("未ログインでもタスクは端末に保存される", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await addTask(page, "ゲストのタスク");
    await page.reload();
    await ready(page);
    await expect(taskByText(page, "ゲストのタスク")).toHaveCount(1);
  });
});

test.describe("分類とフリック", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await ready(page);
  });

  test("タブは 今すぐ・次に・いつか・その他・完了 の5つで、最初は今すぐ", async ({ page }) => {
    const names = await page.getByRole("tab").evaluateAll((els) => els.map((e) => e.textContent!.replace(/\d+/g, "")));
    expect(names).toEqual(["今すぐ", "次に", "いつか", "その他", "完了"]);
    await expect(tab(page, "今すぐ")).toHaveAttribute("aria-selected", "true");
  });

  test("メモは開いているタブの分類に入る（完了タブなら今すぐ）", async ({ page }) => {
    await tab(page, "いつか").click();
    await addTask(page, "いつか行く");
    await expect(taskByText(page, "いつか行く")).toHaveAttribute("data-bucket", "someday");
    await tab(page, "完了").click();
    await memo(page).fill("完了タブから");
    await memo(page).press("Enter");
    await expect(tab(page, "今すぐ")).toContainText("1");
    await tab(page, "今すぐ").click();
    await expect(taskByText(page, "完了タブから")).toHaveAttribute("data-bucket", "now");
  });

  for (const [dir, dx] of [["右", 220], ["左", -220]] as const) {
    test(`${dir}フリックで完了、完了タブで${dir}フリックすると元の分類に戻る`, async ({ page }) => {
      await tab(page, "次に").click();
      await addTask(page, "片付ける");
      await flick(page, taskByText(page, "片付ける"), dx);
      await expect(taskByText(page, "片付ける")).toHaveCount(0);
      await expect(tab(page, "完了")).toContainText("1");
      await tab(page, "完了").click();
      const row = taskByText(page, "片付ける");
      await expect(row).toHaveAttribute("data-done", "true");
      await expect(row.locator(".chip")).toHaveText("次に");
      await flick(page, row, dx);
      await expect(taskByText(page, "片付ける")).toHaveCount(0);
      // The previous toast may still be fading out beside the new one.
      await expect(page.getByRole("status").filter({ hasText: "「次に」に戻しました" })).toBeVisible();
      await tab(page, "次に").click();
      await expect(taskByText(page, "片付ける")).toHaveAttribute("data-done", "false");
    });
  }

  test("フリックでは分類は変わらず、削除もされない", async ({ page }) => {
    await tab(page, "その他").click();
    await addTask(page, "その他のまま");
    await flick(page, taskByText(page, "その他のまま"), -220);
    await tab(page, "完了").click();
    await expect(taskByText(page, "その他のまま")).toHaveAttribute("data-bucket", "other");
    await expect(tab(page, "次に")).toContainText("0");
  });

  test("完了はトーストから元に戻せる", async ({ page }) => {
    await addTask(page, "うっかり");
    await flick(page, taskByText(page, "うっかり"), 220);
    await expect(page.getByRole("status")).toContainText("完了しました");
    await page.getByRole("button", { name: "元に戻す" }).click();
    await expect(taskByText(page, "うっかり")).toHaveAttribute("data-done", "false");
  });

  test("短くゆっくりなドラッグでは何も変わらない", async ({ page }) => {
    await addTask(page, "そのまま");
    const row = taskByText(page, "そのまま");
    await flick(page, row, 40, { steps: 20 });
    await page.waitForTimeout(500);
    await expect(row).toHaveAttribute("data-done", "false");
    await expect(row).toHaveAttribute("data-bucket", "now");
    await expect(row.locator(".card")).toHaveCSS("transform", /matrix\(1, 0, 0, 1, 0, 0\)|none/);
  });

  test("フリック後にカードが展開されない", async ({ page }) => {
    await tab(page, "いつか").click();
    await addTask(page, "展開しない");
    await flick(page, taskByText(page, "展開しない"), -220);
    await tab(page, "完了").click();
    await expect(taskByText(page, "展開しない").getByRole("button", { expanded: true })).toHaveCount(0);
  });

  test("ドラッグ中は左右どちらでも背面に「完了」が現れる", async ({ page }) => {
    await addTask(page, "プレビュー");
    const row = taskByText(page, "プレビュー");
    const box = await settled(row.locator(".card"));
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 30 + i * 12, y);
    await expect(row.locator(".reveal")).toContainText("完了");
    const bg = await row.locator(".reveal").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
    await page.mouse.up();
    await expect(row.locator(".reveal")).not.toContainText("次に");
  });

  test("タップで展開し、ボタンで分類変更・完了・編集・削除できる", async ({ page }) => {
    await addTask(page, "タップ");
    await taskByText(page, "タップ").locator(".card").click();
    await taskByText(page, "タップ").getByRole("button", { name: "いつか", exact: true }).click();
    await expect(taskByText(page, "タップ")).toHaveCount(0);
    await tab(page, "いつか").click();
    const row = taskByText(page, "タップ");
    await row.locator(".card").click();
    const editor = page.getByLabel("タスクを編集");
    await editor.fill("タップ（編集済み）");
    await editor.press("Enter");
    const edited = taskByText(page, "タップ（編集済み）");
    await expect(edited).toHaveCount(1);
    await expect(page.getByRole("button", { name: "削除" })).toHaveCount(0);
    await edited.locator(".card").click();
    await expect(edited.locator(".card")).toHaveAttribute("aria-expanded", "true");
    await edited.getByRole("button", { name: "完了", exact: true }).click();
    await tab(page, "完了").click();
    await expect(edited).toHaveAttribute("data-bucket", "someday");
    await edited.locator(".card").click();
    await expect(edited.locator(".card")).toHaveAttribute("aria-expanded", "true");
    await edited.getByRole("button", { name: "削除" }).click();
    await expect(tasks(page)).toHaveCount(0);
    await expect(page.getByTestId("empty")).toBeVisible();
  });

  test("キーボードの矢印キーでも操作できる", async ({ page }) => {
    await addTask(page, "キー操作");
    await taskByText(page, "キー操作").locator(".card").focus();
    await page.keyboard.press("ArrowLeft");
    await tab(page, "完了").click();
    await expect(taskByText(page, "キー操作")).toHaveAttribute("data-done", "true");
  });

  test("長押しで持ち上げてタブに放り込むと、その分類へ移る", async ({ page }) => {
    await addTask(page, "放り込む");
    await carry(page, taskByText(page, "放り込む"), "いつか");
    await expect(taskByText(page, "放り込む")).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("「いつか」に移動しました");
    await tab(page, "いつか").click();
    await expect(taskByText(page, "放り込む")).toHaveAttribute("data-bucket", "someday");
  });

  test("完了タブに放り込むと完了、完了から分類タブへ放り込むと戻る", async ({ page }) => {
    await tab(page, "次に").click();
    await addTask(page, "片付け");
    await carry(page, taskByText(page, "片付け"), "完了");
    await tab(page, "完了").click();
    await expect(taskByText(page, "片付け")).toHaveAttribute("data-done", "true");
    await carry(page, taskByText(page, "片付け"), "今すぐ");
    await tab(page, "今すぐ").click();
    await expect(taskByText(page, "片付け")).toHaveAttribute("data-done", "false");
    await expect(taskByText(page, "片付け")).toHaveAttribute("data-bucket", "now");
  });

  test("持ち上げ中は運んでいるカードが現れ、上に乗ったタブが光る", async ({ page }) => {
    await addTask(page, "運搬中");
    const box = await settled(taskByText(page, "運搬中").locator(".card"));
    const to = (await tab(page, "その他").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 4 });
    await expect(page.getByTestId("lift-ghost")).toBeVisible();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await expect(tab(page, "その他")).toHaveAttribute("data-drop", "true");
    await page.mouse.up();
    await expect(page.getByTestId("lift-ghost")).toHaveCount(0);
    await expect(tab(page, "その他")).not.toHaveAttribute("data-drop", "true");
  });

  test("タブまで運ばなくても、縦の列のどこで離してもその分類へ移る", async ({ page }) => {
    await addTask(page, "列で放る");
    const box = await settled(taskByText(page, "列で放る").locator(".card"));
    const lane = (await tab(page, "その他").boundingBox())!;
    const viewport = page.viewportSize()!;
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    // Far below the tabs, at the bottom of the screen, inside その他's column.
    await page.mouse.move(lane.x + lane.width / 2, viewport.height - 40, { steps: 10 });
    await expect(page.locator('[data-lane="other"]')).toHaveAttribute("data-active", "true");
    await expect(page.getByTestId("lane")).toHaveCount(5);
    await page.mouse.up();
    await expect(page.getByTestId("lane")).toHaveCount(0);
    await tab(page, "その他").click();
    await expect(taskByText(page, "列で放る")).toHaveAttribute("data-bucket", "other");
  });

  test("自分の列（今いるタブの列）で離すと元に戻り、何も変わらない", async ({ page }) => {
    await addTask(page, "戻る");
    const box = await settled(taskByText(page, "戻る").locator(".card"));
    const home = (await tab(page, "今すぐ").boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.move(home.x + home.width / 2, box.y + box.height + 150, { steps: 10 });
    await expect(page.locator('[data-lane="now"]')).toHaveAttribute("data-active", "false");
    await page.mouse.up();
    await expect(page.getByTestId("lift-ghost")).toHaveCount(0);
    await expect(taskByText(page, "戻る")).toHaveAttribute("data-bucket", "now");
    await expect(taskByText(page, "戻る").locator(".card")).toHaveAttribute("aria-expanded", "false");
  });

  test("すばやく動かした場合は持ち上がらず、ふつうのフリックになる", async ({ page }) => {
    await addTask(page, "素早く");
    await flick(page, taskByText(page, "素早く"), -220);
    await expect(page.getByTestId("lift-ghost")).toHaveCount(0);
    await tab(page, "完了").click();
    await expect(taskByText(page, "素早く")).toHaveCount(1);
  });

  test("長押しして上下にドラッグすると、同じタブの中で並べ替えられる", async ({ page }) => {
    for (const t of ["A案", "B案", "C案"]) await addTask(page, t);
    expect(await order(page)).toEqual(["C案", "B案", "A案"]);
    const step = (await settled(taskByText(page, "C案").locator(".card"))).height + 10;
    await holdAndDrag(page, taskByText(page, "C案"), step * 2 + 10, {
      // Sliding within the tab: no lanes, no ghost — the card itself moves.
      check: async () => {
        await expect(page.getByTestId("lane")).toHaveCount(0);
        await expect(page.getByTestId("lift-ghost")).toHaveCount(0);
      },
    });
    await expect.poll(() => order(page)).toEqual(["B案", "A案", "C案"]);
    await expect(tasks(page).filter({ hasText: "案" })).toHaveCount(3);
    for (const t of ["A案", "B案", "C案"]) await expect(taskByText(page, t)).toHaveAttribute("data-bucket", "now");
    await holdAndDrag(page, taskByText(page, "A案"), -step - 10);
    await expect.poll(() => order(page)).toEqual(["A案", "B案", "C案"]);
  });

  test("並べ替えた順番は新しいメモを足しても、リロードしても残る", async ({ page }) => {
    for (const t of ["一", "二", "三"]) await addTask(page, t);
    const step = (await settled(taskByText(page, "三").locator(".card"))).height + 10;
    await holdAndDrag(page, taskByText(page, "一"), -step * 2 - 10);
    await expect.poll(() => order(page)).toEqual(["一", "三", "二"]);
    await addTask(page, "四");
    await expect.poll(() => order(page)).toEqual(["四", "一", "三", "二"]);
    await page.reload();
    await ready(page);
    await expect.poll(() => order(page)).toEqual(["四", "一", "三", "二"]);
  });

  test("上下に動かさずに離すと何も起きない", async ({ page }) => {
    for (const t of ["動かない1", "動かない2"]) await addTask(page, t);
    await holdAndDrag(page, taskByText(page, "動かない2"), 4);
    await expect.poll(() => order(page)).toEqual(["動かない2", "動かない1"]);
    await expect(page.getByRole("status")).toHaveCount(0);
  });

  test("並べ替え中に横へずらすと、タブへの持ち運びに切り替わる", async ({ page }) => {
    for (const t of ["切替1", "切替2"]) await addTask(page, t);
    await carry(page, taskByText(page, "切替2"), "その他");
    await expect(taskByText(page, "切替2")).toHaveCount(0);
    await expect.poll(() => order(page)).toEqual(["切替1"]);
    await tab(page, "その他").click();
    await expect(taskByText(page, "切替2")).toHaveAttribute("data-bucket", "other");
  });

  test("マウスなら待たずに上下ドラッグで並べ替え、そのままタブまで上げれば移動できる", async ({ page, isMobile }) => {
    test.skip(isMobile, "タッチでは縦スワイプはスクロールなので長押しが必要");
    for (const t of ["即1", "即2", "即3"]) await addTask(page, t);
    const box = await settled(taskByText(page, "即3").locator(".card"));
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy + (box.height + 10) * 2 + 10, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual(["即2", "即1", "即3"]);
    await expect(taskByText(page, "即3")).toHaveAttribute("data-done", "false");

    const from = await settled(taskByText(page, "即1").locator(".card"));
    const to = (await tab(page, "いつか").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
    await page.mouse.up();
    await expect(taskByText(page, "即1")).toHaveCount(0);
    await tab(page, "いつか").click();
    await expect(taskByText(page, "即1")).toHaveAttribute("data-bucket", "someday");
  });

  test("タッチでは待たずに縦に動かしても持ち上がらない（スクロールになる）", async ({ page, isMobile }) => {
    test.skip(!isMobile, "タッチ端末のみ");
    for (const t of ["縦1", "縦2"]) await addTask(page, t);
    const box = await settled(taskByText(page, "縦2").locator(".card"));
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = (type: string, ty: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: ty, id: 1 }] });
    await touch("touchStart", y);
    for (let i = 1; i <= 10; i++) {
      await touch("touchMove", y + i * 15);
      await page.waitForTimeout(16);
    }
    await touch("touchEnd", y + 150);
    await cdp.detach();
    await page.waitForTimeout(400);
    await expect.poll(() => order(page)).toEqual(["縦2", "縦1"]);
  });

  test("キーボードの上下キーでも並べ替えられる", async ({ page }) => {
    for (const t of ["上1", "上2"]) await addTask(page, t);
    await taskByText(page, "上2").locator(".card").focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => order(page)).toEqual(["上1", "上2"]);
  });

  test("下までスクロールしていてもタブは見えたまま", async ({ page }) => {
    for (let i = 0; i < 14; i++) await addTask(page, `たくさん${i}`);
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(300);
    await expect(tab(page, "完了")).toBeInViewport();
    await carry(page, taskByText(page, "たくさん0"), "完了");
    await expect(tab(page, "完了")).toContainText("1");
  });

  test("以前の形式（未着手・進行中・完了）で保存したタスクも読み込める", async ({ page }) => {
    await page.evaluate(() =>
      localStorage.setItem(
        "flick:guest",
        JSON.stringify([
          { id: "legacy-0001", text: "旧進行中", status: "doing", created_at: 1, updated_at: 1 },
          { id: "legacy-0002", text: "旧完了", status: "done", created_at: 2, updated_at: 2 },
        ]),
      ),
    );
    await page.reload();
    await ready(page);
    await expect(taskByText(page, "旧進行中")).toHaveAttribute("data-bucket", "now");
    await tab(page, "完了").click();
    await expect(taskByText(page, "旧完了")).toHaveAttribute("data-done", "true");
  });
});

test.describe("Google認証とクラウド同期", () => {
  test("ログインボタンからGoogle認証のみを提示する", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await page.getByRole("button", { name: "ログイン" }).click();
    const dialog = page.getByRole("dialog", { name: "ログイン" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link")).toHaveCount(1);
    await expect(dialog.getByRole("link", { name: "Googleでログイン" })).toHaveAttribute("href", "/auth/google");
  });

  test("/auth/google は PKCE 付きで Google の認可画面へリダイレクトする", async ({ request }) => {
    const res = await request.get("/auth/google", { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    const url = new URL(res.headers()["location"]);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(res.headers()["set-cookie"]).toMatch(/oauth=.*HttpOnly/i);
  });

  test("state不一致のコールバックは拒否される", async ({ page }) => {
    await page.goto("/auth/google/callback?code=x&state=forged");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("status")).toHaveText("ログインできませんでした");
  });

  test("ログイン後のタスクはサーバーに保存され、リロード後も残る", async ({ page }) => {
    await login(page);
    await ready(page);
    await addTask(page, "クラウド");
    await carry(page, taskByText(page, "クラウド"), "次に");
    await expect(tab(page, "次に")).toContainText("1");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await ready(page);
    await tab(page, "次に").click();
    await expect(taskByText(page, "クラウド")).toHaveAttribute("data-bucket", "later");
  });

  test("ログイン中の並べ替えはサーバーに保存される", async ({ page }) => {
    await login(page);
    await ready(page);
    for (const t of ["朝", "昼", "夜"]) await addTask(page, t);
    const step = (await settled(taskByText(page, "夜").locator(".card"))).height + 10;
    await holdAndDrag(page, taskByText(page, "夜"), step * 2 + 10);
    await expect.poll(() => order(page)).toEqual(["昼", "朝", "夜"]);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await ready(page);
    await expect.poll(() => order(page)).toEqual(["昼", "朝", "夜"]);
  });

  test("ログイン前に書いたタスクはログイン時にアカウントへ取り込まれる", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await addTask(page, "ゲストから移行");
    await login(page);
    await ready(page);
    await expect(taskByText(page, "ゲストから移行")).toHaveCount(1);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await ready(page);
    await expect(taskByText(page, "ゲストから移行")).toHaveCount(1);
  });

  test("ログアウトするとゲスト状態に戻る", async ({ page }) => {
    await login(page);
    await ready(page);
    await addTask(page, "非公開");
    await page.getByRole("button", { name: "アカウント" }).click();
    await page.getByRole("menuitem", { name: "ログアウト" }).click();
    await expect(page.getByRole("button", { name: "ログイン" })).toBeVisible();
    await expect(taskByText(page, "非公開")).toHaveCount(0);
    expect((await page.request.get("/api/me")).status()).toBe(401);
  });

  test("他人のタスクは閲覧・変更できない", async ({ browser }) => {
    const alice = await browser.newPage();
    await login(alice);
    await ready(alice);
    await addTask(alice, "アリスの秘密");
    await alice.waitForLoadState("networkidle");
    const { tasks: list } = await (await alice.request.get("/api/tasks")).json();
    const id = list[0].id as string;

    const bob = await browser.newPage();
    await login(bob);
    const bobList = await (await bob.request.get("/api/tasks")).json();
    expect(bobList.tasks).toEqual([]);
    const patch = await bob.request.patch(`/api/tasks/${id}`, { data: { done: true } });
    expect(patch.status()).toBe(404);
    await bob.request.delete(`/api/tasks/${id}`);
    const after = await (await alice.request.get("/api/tasks")).json();
    expect(after.tasks[0]).toMatchObject({ id, done: 0, bucket: "now" });
  });

  test("未認証のAPIアクセスは401", async ({ request }) => {
    expect((await request.get("/api/tasks")).status()).toBe(401);
    expect((await request.post("/api/ai/suggest", { data: { text: "x" } })).status()).toBe(401);
  });

  test("本番設定には dev-login / AI スタブが含まれない", async ({ request }) => {
    // The e2e environment enables it; production config (top-level wrangler vars) does not define DEV_LOGIN.
    const config = await import("node:fs").then((fs) => fs.readFileSync("wrangler.jsonc", "utf8"));
    const topLevel = config.slice(0, config.indexOf('"env"'));
    expect(topLevel).not.toContain("DEV_LOGIN");
    expect(topLevel).not.toContain("AI_MOCK");
    expect((await request.get("/auth/dev-login", { maxRedirects: 0 })).status()).toBe(302);
  });
});

test.describe("AI（Workers AI）", () => {
  test("未ログインでAIを押すとログインを求める", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await memo(page).fill("買い物、掃除");
    await page.getByRole("button", { name: "AIでタスクに分割" }).click();
    await expect(page.getByRole("dialog", { name: "ログイン" })).toBeVisible();
  });

  test("メモをAIでタスクに分割し、選んだものだけ追加する", async ({ page }) => {
    await login(page);
    await ready(page);
    await memo(page).fill("牛乳を買う、メールを返す、部屋を掃除する");
    await page.getByRole("button", { name: "AIでタスクに分割" }).click();
    const dialog = page.getByRole("dialog", { name: "AI" });
    await expect(dialog.getByTestId("suggestion")).toHaveCount(3);
    await dialog.getByRole("checkbox", { name: "メールを返す" }).click();
    await expect(dialog.getByRole("checkbox", { name: "メールを返す" })).toHaveAttribute("aria-checked", "false");
    await dialog.getByRole("button", { name: "2件追加" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(taskByText(page, "牛乳を買う")).toHaveCount(1);
    await expect(taskByText(page, "部屋を掃除する")).toHaveCount(1);
    await expect(taskByText(page, "メールを返す")).toHaveCount(0);
    await expect(memo(page)).toHaveValue("");
  });

  test("AI応答待ちはスケルトンを表示する", async ({ page }) => {
    await login(page);
    await ready(page);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/ai/suggest", async (route) => {
      await gate;
      await route.continue();
    });
    await memo(page).fill("A、B");
    await page.getByRole("button", { name: "AIでタスクに分割" }).click();
    await expect(page.getByTestId("ai-loading")).toBeVisible();
    release();
    await expect(page.getByTestId("suggestion")).toHaveCount(2);
  });

  test("AIが失敗したら再試行できる", async ({ page }) => {
    await login(page);
    await ready(page);
    let fail = true;
    await page.route("**/api/ai/suggest", (route) =>
      fail ? route.fulfill({ status: 502, body: "{}" }) : route.continue(),
    );
    await memo(page).fill("X、Y");
    await page.getByRole("button", { name: "AIでタスクに分割" }).click();
    fail = false;
    await page.getByRole("button", { name: "再試行" }).click();
    await expect(page.getByTestId("suggestion")).toHaveCount(2);
  });

  test("タスクのボタンに「AIで分解」は無い", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await addTask(page, "引っ越し");
    await taskByText(page, "引っ越し").locator(".card").click();
    await expect(taskByText(page, "引っ越し").locator(".card")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: /分解/ })).toHaveCount(0);
  });

  test("シートは下スワイプで閉じる", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await page.getByRole("button", { name: "ログイン" }).click();
    const sheet = page.getByRole("dialog", { name: "ログイン" });
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((el) => el.style.transform)).toMatch(/^(none)?$/);
    const box = await settled(sheet);
    await page.mouse.move(box.x + box.width / 2, box.y + 10);
    await page.mouse.down();
    // Stay inside the viewport: pointer events stop at the window edge.
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(box.x + box.width / 2, box.y + 10 + i * 15);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect(sheet).toHaveCount(0);
  });
});

test.describe("見た目", () => {
  test("白ベースのLiquid Glass（背景ぼかし）が適用されている", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    const header = page.locator(".header");
    const style = await header.evaluate((el) => {
      const s = getComputedStyle(el);
      return { backdrop: s.backdropFilter || (s as unknown as Record<string, string>).webkitBackdropFilter };
    });
    expect(style.backdrop).toContain("blur");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    expect(Math.min(r, g, b)).toBeGreaterThan(235);
  });

  test("モバイル幅で横スクロールが発生しない", async ({ page }) => {
    await page.goto("/");
    await ready(page);
    await addTask(page, "とても長いタスク名".repeat(10));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
