#!/usr/bin/env node
/**
 * 시트 · 딤 · 스낵바 · 히스토리 · 오류 경계 · 키보드가 뜬 채 닫기를 크로미움에서 확인한다 — groo-damda-front 에서 들인 겹침 수정
 * (#621 · #623 · #626 · #627 · #628 · #630 · #631)의 담다 시험(vitest · jsdom)을 이 레포에 맞게 옮긴 것이다. 스크롤 칸 가장자리
 * (#680 · #685 ~ #688 — 무대 edge) · 키보드 초점 드러내기의 Field 한 벌 기준(무대 field — 키보드가 닫힌 뒤 포함)도 같은 자리에서 본다. EDGE_LOG=1 이면 그 잰
 * 값을 줄마다 찍는다.
 *
 * 이 레포에는 단위 테스트 러너가 없어 check-auth-callback 처럼 개발 서버와 Playwright 로 실제 화면을 돈다. 무대는
 * scripts/check-overlay/harness.tsx(개발 서버만 그린다 — 운영 빌드에 들어가지 않는다). 키보드는 크로미움에 없으므로
 * window.visualViewport 를 가짜로 바꿔 끼워 보이는 영역 크기를 준다(담다 시험과 같은 방식, 레이아웃 714).
 * 실기기(iPhone Safari 26)의 그림 — 띠가 실제로 딤 색인지, 도구줄 위에 버튼이 서는지 — 는 여기서 볼 수 없다(QA 몫).
 *
 * 사용: node scripts/check-overlay.mjs [이름 일부 — 그 시험만]
 * Playwright 의 Chromium 이 필요하다 — 처음 한 번 `npx playwright install chromium`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = "/scripts/check-overlay/harness.html";
const LAYOUT = 714;
const IOS26 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const IOS26_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.7390.96 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";

// 키보드 흉내 — 보이는 영역(visualViewport)을 가짜로 바꿔 끼운다. __vv(높이, 밀림)로 키보드를 올리고 내린다
function fakeVisualViewport(layout) {
  const vv = new EventTarget();
  Object.assign(vv, { scale: 1, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, width: 390, height: layout });
  Object.defineProperty(window, "visualViewport", { configurable: true, get: () => vv });
  window.__vv = (height, offsetTop = 0, scale = 1) => {
    Object.assign(vv, { height, offsetTop, scale });
    vv.dispatchEvent(new Event("resize"));
  };
}

const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0 } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch();

async function open(scene, { ua, width = 390 } = {}) {
  const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width, height: LAYOUT }, ...(ua ? { userAgent: ua } : {}) });
  await ctx.addInitScript(fakeVisualViewport, LAYOUT);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}${HARNESS}?scene=${scene}`);
  return { ctx, page, errors };
}

async function openSheet(page) {
  await page.locator("[data-check=open]").click();
  await page.locator("[data-slot=bottom-sheet-close]").waitFor();
  // 올라오는 모션이 끝날 때까지
  await page.waitForTimeout(400);
}

const sheetSurface = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("[role=dialog]");
    return { bottom: el?.style.bottom ?? "", maxHeight: el?.style.maxHeight ?? "" };
  });

// ── 딤이 열린 동안 body 바탕(src/index.css — 담다 #630) ──
// 계산된 html · body 바탕색과, 같은 자리에서 푼 토큰 값(body 원래 바탕 · 딤 라이트 · 딤 다크)
const bgColors = (page) =>
  page.evaluate(() => {
    const probe = (value) => {
      const el = document.createElement("i");
      el.style.backgroundColor = value;
      document.body.appendChild(el);
      const got = getComputedStyle(el).backgroundColor;
      el.remove();
      return got;
    };
    return {
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      basement: probe("var(--color-bg-layer-basement)"),
      dimLight: probe("var(--overlay-dim-light)"),
      dimDark: probe("var(--overlay-dim-dark)"),
    };
  });
const TRANSPARENT = "rgba(0, 0, 0, 0)";
// 딤이 걸렸는지 — html 은 body 원래 바탕, body 는 그 판의 딤 토큰
const dimmedOf = (c, dark = false) => c.html === c.basement && c.body === (dark ? c.dimDark : c.dimLight);
// 걸리지 않았는지 — html 은 바탕 없음(body 바탕이 캔버스로 번진다), body 는 원래 바탕
const plainOf = (c) => c.html === TRANSPARENT && c.body === c.basement;
const setDim = async (page, next, wait = 0) => {
  await page.evaluate((n) => window.__check.dim(n), next);
  await page.waitForTimeout(wait);
};
const setDark = (page, on) =>
  page.evaluate((v) => {
    document.documentElement.classList.toggle("dark", v);
    if (v) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
  }, on);
// 이 규칙을 끈 모습(열린 표면은 그대로) — 규칙 전의 html · body 바탕
const RULE_OFF =
  "html { background-color: transparent !important } body { background-color: var(--color-bg-layer-basement) !important }";

// src/index.css 의 딤 바탕 규칙 블록 — `:root:has(` 부터 그 블록이 닫히는 `\n  }` 까지
const indexCss = readFileSync(resolve(ROOT, "src/index.css"), "utf8");
const dimBlock = () => {
  const start = indexCss.indexOf("\n  :root:has(");
  if (start < 0) return null;
  const end = indexCss.indexOf("\n  }\n", start);
  return indexCss.slice(start, end + 4);
};
const cssFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : [],
  );
const codeFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? codeFiles(join(dir, e.name))
      : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
// 딤 표면 — [이름, 여는 값, 딤 slot]
const DIM_SURFACES = [
  ["시트", { sheet: true }, "bottom-sheet-overlay"],
  ["Menu Sheet", { menu: true }, "bottom-sheet-overlay"],
  ["대화상자", { dialog: true }, "dialog-overlay"],
  ["확인창", { ask: true }, "alert-dialog-overlay"],
  ["사이드 패널(폰 주 메뉴 서랍)", { panel: true }, "side-panel-overlay"],
];

// ── 키보드가 뜬 채 닫기(담다 #631) ──
// 무대 keyboard — 처음부터 열린 폼 표면(시트, ?dialog 면 1280 대화상자) 하나와 입력 칸. 실제로 닫힌 횟수는 __check.closes.
// 키보드는 가짜 보이는 영역으로 올린다(714 → 384, 가린 높이 330 — 판정 60 을 넘는다)
const KB_UP = 384;
const KB_HALF = 600; // 반쯤 돌아온 resize — 가린 높이 114, 아직 키보드
const KB_WAIT = 400; // KEYBOARD_CLOSE_WAIT_MS

async function openKeyboard({ dialog = false, dirty = false, keyboard = true, ua } = {}) {
  const scene = `keyboard${dialog ? "&dialog" : ""}${dirty ? "&dirty" : ""}`;
  const opened = await open(scene, { width: dialog ? 1280 : 390, ua });
  const { page } = opened;
  await page.locator(`[data-slot=${dialog ? "dialog" : "bottom-sheet"}-close]`).waitFor();
  await page.waitForTimeout(400);
  if (keyboard) {
    await page.evaluate((h) => {
      document.querySelector("[data-check=input]").focus();
      window.__vv(h, 0);
    }, KB_UP);
    await page.waitForTimeout(50);
  }
  return opened;
}
const closesOf = (page) => page.evaluate(() => Number(window.__check.closes));
const kbDown = (page) => page.evaluate((h) => window.__vv(h, 0), LAYOUT);
const inputFocused = (page) =>
  page.evaluate(() => document.activeElement === document.querySelector("[data-check=input]"));
// [×] 에 손가락(또는 마우스) 누름 — 단추 가운데(또는 밖으로 밀어 dx), 이어 click 을 보낼지
const press = (page, slot, { type = "touch", dx = 0, end = "pointerup", click = false } = {}) =>
  page.evaluate(
    ([s, t, d, e, c]) => {
      const el = document.querySelector(`[data-slot=${s}]`);
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const fire = (name, px) =>
        el.dispatchEvent(
          new PointerEvent(name, {
            bubbles: true,
            cancelable: true,
            pointerId: 7,
            pointerType: t,
            isPrimary: true,
            button: 0,
            clientX: px,
            clientY: y,
          }),
        );
      fire("pointerdown", x);
      fire(e, x + d);
      if (!c) return null;
      const ev = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    },
    [slot, type, dx, end, click],
  );

function KEYBOARD_CASES() {
  return [
    ...[
      ["시트", false, "bottom-sheet-close"],
      ["대화상자(1280 · 태블릿 키보드)", true, "dialog-close"],
    ].map(([label, dialog, slot]) => ({
      name: `키보드가 뜬 채 닫기 — ${label} [×]: 칸의 초점을 빼 키보드를 내리고, 보이는 영역이 돌아온 뒤 닫는다`,
      async run() {
        const { ctx, page, errors } = await openKeyboard({ dialog });
        const before = await inputFocused(page);
        await page.evaluate((s) => document.querySelector(`[data-slot=${s}]`).click(), slot);
        const right = await page.evaluate(() => ({
          closes: Number(window.__check.closes),
          inSurface: !!document.activeElement?.closest("[role=dialog]"),
        }));
        const blurred = !(await inputFocused(page));
        await page.waitForTimeout(150);
        const waiting = await closesOf(page);
        await kbDown(page);
        await page.waitForTimeout(30);
        const after = await closesOf(page);
        await ctx.close();
        const p = [];
        if (!before) p.push("칸에 초점이 없었다(무대)");
        if (right.closes !== 0) p.push("키보드가 떠 있는데 바로 닫았다");
        if (!blurred) p.push("칸에 초점이 남았다(키보드가 안 내려간다)");
        if (!right.inSurface) p.push("초점이 표면 밖으로 나갔다");
        if (waiting !== 0) p.push("보이는 영역이 돌아오기 전에 닫았다");
        if (after !== 1) p.push(`돌아온 뒤 닫힌 횟수 ${after}`);
        if (errors.length) p.push(errors.join(" / "));
        return p;
      },
    })),
    {
      name: `키보드가 뜬 채 닫기 — 보이는 영역이 돌아왔다는 알림이 없어도 상한(${KB_WAIT}ms) 뒤에 닫는다`,
      async run() {
        const { ctx, page } = await openKeyboard();
        await page.locator("[data-slot=bottom-sheet-close]").dispatchEvent("click");
        await page.waitForTimeout(KB_WAIT - 150);
        const early = await closesOf(page);
        await page.waitForTimeout(300);
        const late = await closesOf(page);
        await ctx.close();
        const p = [];
        if (early !== 0) p.push("상한 전에 닫았다");
        if (late !== 1) p.push(`상한 뒤 닫힌 횟수 ${late}`);
        return p;
      },
    },
    {
      name: "키보드가 뜬 채 닫기 — 기다리는 동안 다시 눌러도([×] · Esc · [×]) 한 번만 닫는다",
      async run() {
        const { ctx, page } = await openKeyboard();
        const close = page.locator("[data-slot=bottom-sheet-close]");
        await close.dispatchEvent("click");
        await page.keyboard.press("Escape");
        await close.dispatchEvent("click");
        await page.waitForTimeout(KB_WAIT + 100);
        const closes = await closesOf(page);
        await ctx.close();
        return closes === 1 ? [] : [`닫힌 횟수 ${closes}`];
      },
    },
    {
      name: "키보드가 뜬 채 닫기 — 보이는 영역이 반쯤 돌아온 resize 에는 아직 닫지 않는다",
      async run() {
        const { ctx, page } = await openKeyboard();
        await page.locator("[data-slot=bottom-sheet-close]").dispatchEvent("click");
        await page.evaluate((h) => window.__vv(h, 0), KB_HALF);
        await page.waitForTimeout(30);
        const half = await closesOf(page);
        await kbDown(page);
        await page.waitForTimeout(30);
        const full = await closesOf(page);
        await ctx.close();
        const p = [];
        if (half !== 0) p.push("반쯤 돌아왔는데 닫았다");
        if (full !== 1) p.push(`다 돌아온 뒤 닫힌 횟수 ${full}`);
        return p;
      },
    },
    {
      name: "키보드가 뜬 채 닫기 — 키보드가 없으면 그 자리에서 바로 닫는다(지금 동작 그대로)",
      async run() {
        const { ctx, page } = await openKeyboard({ keyboard: false });
        const closes = await page.evaluate(() => {
          document.querySelector("[data-slot=bottom-sheet-close]").click();
          return Number(window.__check.closes);
        });
        await ctx.close();
        return closes === 1 ? [] : [`같은 틱에 닫힌 횟수 ${closes}`];
      },
    },
    {
      name: "키보드가 뜬 채 닫기 — 초점 칸 없이 키보드만 내려가는 중(도구줄 [완료] 뒤 곧바로 [×])이어도 다 내려간 뒤에 닫는다",
      async run() {
        const { ctx, page } = await openKeyboard();
        await page.evaluate(() => document.querySelector("[data-check=input]").blur());
        await page.locator("[data-slot=bottom-sheet-close]").dispatchEvent("click");
        const waiting = await closesOf(page);
        await kbDown(page);
        await page.waitForTimeout(30);
        const after = await closesOf(page);
        await ctx.close();
        const p = [];
        if (waiting !== 0) p.push("키보드가 내려가는 중인데 바로 닫았다");
        if (after !== 1) p.push(`내려간 뒤 닫힌 횟수 ${after}`);
        return p;
      },
    },
    {
      name: "키보드가 뜬 채 닫기 — 기다리는 동안 시트가 내려가면(언마운트) 늦게 닫지 않는다",
      async run() {
        const { ctx, page, errors } = await openKeyboard();
        await page.locator("[data-slot=bottom-sheet-close]").dispatchEvent("click");
        await page.evaluate(() => window.__check.unmount());
        await kbDown(page);
        await page.waitForTimeout(KB_WAIT + 100);
        const closes = await closesOf(page);
        await ctx.close();
        const p = [];
        if (closes !== 0) p.push(`내려간 뒤 늦게 닫았다(${closes})`);
        if (errors.length) p.push(errors.join(" / "));
        return p;
      },
    },
    // ── 닫기 [×] 를 뗄 때 닫기(release-press) ──
    {
      name: "[×] 뗄 때 — 키보드가 뜬 채 손가락으로 누르면 click 이 오지 않아도(pointerdown · pointerup 만) 닫는다",
      async run() {
        const { ctx, page } = await openKeyboard();
        await press(page, "bottom-sheet-close");
        const blurred = !(await inputFocused(page));
        await kbDown(page);
        await page.waitForTimeout(30);
        const closes = await closesOf(page);
        await ctx.close();
        const p = [];
        if (!blurred) p.push("뗐는데 키보드를 내리지 않았다");
        if (closes !== 1) p.push(`닫힌 횟수 ${closes}`);
        return p;
      },
    },
    {
      name: "[×] 뗄 때 — 이어 온 같은 누름의 click 은 거둔다(닫기는 한 번)",
      async run() {
        const { ctx, page } = await openKeyboard();
        await press(page, "bottom-sheet-close");
        await kbDown(page); // 뗄 때 청한 닫기가 끝난다
        await page.waitForTimeout(30);
        await page.evaluate(() =>
          document
            .querySelector("[data-slot=bottom-sheet-close]")
            ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })),
        );
        await page.waitForTimeout(KB_WAIT + 100);
        const closes = await closesOf(page);
        await ctx.close();
        return closes === 1 ? [] : [`닫힌 횟수 ${closes}`];
      },
    },
    {
      name: "[×] 뗄 때 — 바뀐 값이 있으면 뗄 때 한 번만 묻고, 이어 온 click 이 다시 청하지 않는다",
      async run() {
        const { ctx, page } = await openKeyboard({ dirty: true });
        await press(page, "bottom-sheet-close", { click: true });
        await kbDown(page);
        await page.waitForTimeout(400);
        const asked = await page.locator('[role=alertdialog][data-state="open"]').count();
        const closes = await closesOf(page);
        await ctx.close();
        const p = [];
        if (asked !== 1) p.push(`확인창 ${asked}개`);
        if (closes !== 0) p.push("묻지 않고 닫았다");
        return p;
      },
    },
    ...[
      ["단추 밖으로 밀고 떼면", { dx: 200 }],
      ["터치가 취소되면(pointercancel — 스크롤 · 끌기)", { end: "pointercancel" }],
      ["마우스는", { type: "mouse" }],
    ].map(([label, opts]) => ({
      name: `[×] 뗄 때 — ${label} 뗄 때 닫지 않는다`,
      async run() {
        const { ctx, page } = await openKeyboard();
        await press(page, "bottom-sheet-close", opts);
        const focused = await inputFocused(page);
        await kbDown(page);
        await page.waitForTimeout(KB_WAIT + 100);
        const closes = await closesOf(page);
        await ctx.close();
        const p = [];
        if (!focused) p.push("칸의 초점을 뺐다(닫기를 청했다)");
        if (closes !== 0) p.push(`닫혔다(${closes})`);
        return p;
      },
    })),
    {
      name: "[×] 뗄 때 — 마우스 · 키보드 없는 터치는 click 그대로다(뗄 때는 닫지 않고 click 에 닫는다)",
      async run() {
        const p = [];
        for (const [label, keyboard, type] of [
          ["마우스", true, "mouse"],
          ["키보드 없는 터치", false, "touch"],
        ]) {
          const { ctx, page } = await openKeyboard({ keyboard });
          await press(page, "bottom-sheet-close", { type });
          const onRelease = await closesOf(page);
          await page.evaluate(() =>
            document
              .querySelector("[data-slot=bottom-sheet-close]")
              .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })),
          );
          if (keyboard) await kbDown(page);
          await page.waitForTimeout(30);
          const onClick = await closesOf(page);
          await ctx.close();
          if (onRelease !== 0) p.push(`${label} — 뗄 때 닫았다`);
          if (onClick !== 1) p.push(`${label} — click 에 닫힌 횟수 ${onClick}`);
        }
        return p;
      },
    },
    {
      name: "[×] 뗄 때 — 키보드(Enter · Space)로 누른 click(detail 0)은 그대로 닫는다",
      async run() {
        const p = [];
        for (const key of ["Enter", "Space"]) {
          const { ctx, page } = await openKeyboard();
          await page.evaluate(() => document.querySelector("[data-slot=bottom-sheet-close]").focus());
          await page.keyboard.press(key);
          await kbDown(page);
          await page.waitForTimeout(30);
          const closes = await closesOf(page);
          await ctx.close();
          if (closes !== 1) p.push(`${key} — 닫힌 횟수 ${closes}`);
        }
        return p;
      },
    },
    {
      name: "[×] 뗄 때 — 대화상자(1280 · 태블릿)도 같고, 이어 온 click 은 Radix 닫기로 넘기지 않는다",
      async run() {
        const { ctx, page } = await openKeyboard({ dialog: true });
        const prevented = await press(page, "dialog-close", { click: true });
        const blurred = !(await inputFocused(page));
        await kbDown(page);
        await page.waitForTimeout(KB_WAIT + 100);
        const closes = await closesOf(page);
        await ctx.close();
        const p = [];
        if (!blurred) p.push("뗐는데 키보드를 내리지 않았다");
        if (prevented !== true) p.push("이어 온 click 을 Radix 로 넘겼다");
        if (closes !== 1) p.push(`닫힌 횟수 ${closes}`);
        return p;
      },
    },
    // ── 키보드 경로 히스토리(app-history.test) — 닫힌 뒤 누른 탭이 앞으로 칸을 잘라 뒤로 켜짐 · 앞으로 꺼짐 ──
    ...[
      ["키보드가 다 내려가고 시트가 닫힌 뒤", true],
      ["시트가 닫히는 바로 그 틱(되돌림이 끝나기 전)", false],
    ].map(([when, settledFirst]) => ({
      name: `키보드 경로 히스토리 — ${when} 누른 탭은 한 번에 옮기고, 뒤로 켜짐 · 앞으로 꺼짐(닫은 칸이 앞으로 칸으로 남지 않는다)`,
      async run() {
        const { ctx, page, errors } = await openKeyboard();
        const opened = await page.evaluate(() => ({ len: history.length, flag: history.state?.grooOverlayBack === true }));
        await page.locator("[data-slot=bottom-sheet-close]").dispatchEvent("click");
        const waiting = await page.evaluate(() => history.state?.grooOverlayBack === true);
        if (settledFirst) {
          await kbDown(page);
          await page.waitForTimeout(600);
          await page.evaluate(() => window.__check.navigate("/b"));
        } else {
          // 닫힌 정리가 칸 되돌림(history.go)을 건 바로 그때(popstate 전) — 키보드가 내려가며 iOS 가 보내는 scroll 도 함께
          await page.evaluate((h) => {
            const go = history.go.bind(history);
            history.go = (d) => {
              history.go = go;
              go(d);
              window.__check.navigate("/b");
            };
            window.visualViewport.dispatchEvent(new Event("scroll"));
            window.__vv(h, 0);
            window.dispatchEvent(new Event("scroll"));
          }, LAYOUT);
        }
        await page.waitForTimeout(600);
        const moved = await page.evaluate(() => ({
          len: history.length,
          path: location.pathname,
          shown: document.querySelector("[data-check=path]")?.textContent,
          flag: history.state?.grooOverlayBack === true,
        }));
        const forward = await page.evaluate(() => {
          // 앞으로 칸이 있는지 — navigation API(크로미움)
          return window.navigation ? window.navigation.canGoForward : null;
        });
        await page.goBack();
        await page.waitForTimeout(300);
        const back = await page.evaluate(() => ({ path: location.pathname, flag: history.state?.grooOverlayBack === true }));
        await ctx.close();
        const p = [];
        if (!opened.flag) p.push("열 때 칸을 쌓지 않았다");
        if (!waiting) p.push("키보드가 내려가는 동안 칸을 먼저 되돌렸다");
        if (moved.path !== "/b" || moved.shown !== "/b") p.push(`옮긴 화면이 아니다 ${JSON.stringify(moved)}`);
        if (moved.flag) p.push("닫은 시트 칸에 서 있다");
        if (moved.len !== opened.len) p.push(`히스토리 길이 ${moved.len}(연 때 ${opened.len}) — 닫은 칸이 남았거나 두 번 옮겼다`);
        if (forward === true) p.push("앞으로 가기가 켜져 있다");
        if (back.path !== HARNESS || back.flag) p.push(`뒤로 가기가 ${JSON.stringify(back)}`);
        if (errors.length) p.push(errors.join(" / "));
        return p;
      },
    })),
    {
      name: "키보드 경로 히스토리 — 키보드가 뜬 채 뒤로 가기는 키보드를 내린 뒤 시트를 닫고(칸은 브라우저가 썼다) 화면은 그대로",
      async run() {
        const { ctx, page, errors } = await openKeyboard();
        const opened = await page.evaluate(() => history.length);
        await page.evaluate(() => history.back());
        await page.waitForTimeout(150);
        const waiting = await page.evaluate(() => ({
          closes: Number(window.__check.closes),
          input: document.activeElement === document.querySelector("[data-check=input]"),
        }));
        await kbDown(page);
        await page.waitForTimeout(600);
        const after = await page.evaluate(() => ({
          closes: Number(window.__check.closes),
          len: history.length,
          path: location.pathname,
          flag: history.state?.grooOverlayBack === true,
        }));
        await ctx.close();
        const p = [];
        if (waiting.closes !== 0) p.push("키보드가 내려가기 전에 닫았다");
        if (waiting.input) p.push("칸에 초점이 남았다");
        if (after.closes !== 1) p.push(`닫힌 횟수 ${after.closes}`);
        if (after.path !== HARNESS || after.flag) p.push(`화면이 ${JSON.stringify(after)}`);
        if (after.len !== opened) p.push(`히스토리 길이 ${after.len}(연 때 ${opened})`);
        if (errors.length) p.push(errors.join(" / "));
        return p;
      },
    },
  ];
}

const cases = [
  {
    name: "UA 판정 — iPhone 사파리 26 이상만 56, 18 · iPhone 크롬 · 맥 사파리 · 안드로이드 · 데스크톱은 0",
    async run() {
      const { ctx, page } = await open("sheet");
      const got = await page.evaluate(
        ([ios26, ios26chrome, android]) => {
          const r = window.__check.keyboardToolbarReserve;
          return [
            r(ios26),
            r(ios26.replace("Version/26.0", "Version/27.2")),
            r(ios26.replace("Version/26.0", "Version/18.6")),
            r(ios26chrome),
            r("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"),
            r(android),
            r(),
          ];
        },
        [IOS26, IOS26_CHROME, ANDROID_CHROME],
      );
      await ctx.close();
      const want = [56, 56, 0, 0, 0, 0, 0];
      return JSON.stringify(got) === JSON.stringify(want) ? [] : [`${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`];
    },
  },
  {
    name: "딤 — 화면 위아래로 한 화면씩 넘치고(inset-0 없음) 키보드가 떠도 그대로, 띠 덮개(keyboard-band)를 만들지 않는다",
    async run() {
      const { ctx, page } = await open("sheet", { ua: IOS26 });
      const childrenBefore = await page.evaluate(() => document.body.children.length);
      await openSheet(page);
      const read = () =>
        page.evaluate(() => {
          const dim = [...document.querySelectorAll("div")].find((d) => d.className.includes("-top-[100lvh]"));
          if (!dim) return null;
          const r = dim.getBoundingClientRect();
          const hit = document.elementFromPoint(2, 2);
          return {
            cls: dim.className,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            inline: dim.style.top + dim.style.bottom + dim.style.height,
            cornerIsDim: hit === dim,
            bodyChildren: document.body.children.length,
          };
        });
      const before = await read();
      await page.evaluate(() => window.__vv(484, 0));
      await page.waitForTimeout(100);
      const during = await read();
      await page.evaluate((h) => window.__vv(h, 0), LAYOUT);
      await page.waitForTimeout(100);
      const after = await read();
      await ctx.close();
      const p = [];
      if (!before) return ["딤에 넘침 범위 클래스가 없다"];
      if (/(^|\s)inset-0(\s|$)/.test(before.cls)) p.push("딤에 inset-0 이 남았다");
      if (before.top !== -LAYOUT || before.bottom !== LAYOUT * 2) p.push(`딤 범위 ${before.top}~${before.bottom}`);
      if (!before.cornerIsDim) p.push("화면 귀퉁이를 누르면 딤이 아니다");
      if (before.inline) p.push(`딤에 인라인 자리가 박혔다(${before.inline})`);
      if (JSON.stringify(before) !== JSON.stringify(during) || JSON.stringify(before) !== JSON.stringify(after))
        p.push("키보드가 뜨고 내릴 때 딤이 바뀌었다");
      if (during && during.bodyChildren !== before.bodyChildren) p.push("키보드가 뜨자 body 에 덮개가 생겼다");
      if (before.bodyChildren < childrenBefore) p.push("body 자식 수가 이상하다");
      return p;
    },
  },
  ...[
    { state: "(A) 알약 · 도구줄 뜸", visual: 384, top: 274 },
    { state: "(B) 알약 없음 · 도구줄이 보이는 영역 안", visual: 484, top: 0 },
  ].flatMap(({ state, visual, top }) => [
    {
      name: `iPhone 사파리 26 ${state} — 시트 아래 변 = 보이는 영역 아래 끝 + 56, 높이 상한 = (보이는 높이 − 56) × 0.9`,
      async run() {
        const { ctx, page } = await open("sheet", { ua: IOS26 });
        await openSheet(page);
        await page.evaluate(([v, t]) => window.__vv(v, t), [visual, top]);
        await page.waitForTimeout(100);
        const got = await sheetSurface(page);
        await page.evaluate((h) => window.__vv(h, 0), LAYOUT);
        await page.waitForTimeout(100);
        const gone = await sheetSurface(page);
        await ctx.close();
        const want = { bottom: `${LAYOUT - (top + visual) + 56}px`, maxHeight: `${Math.floor((visual - 56) * 0.9)}px` };
        const p = [];
        if (JSON.stringify(got) !== JSON.stringify(want)) p.push(`${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
        if (gone.bottom || gone.maxHeight) p.push(`키보드를 내려도 남았다 ${JSON.stringify(gone)}`);
        return p;
      },
    },
    ...[
      ["iPhone 크롬", IOS26_CHROME],
      ["안드로이드 크롬", ANDROID_CHROME],
    ].map(([browserName, ua]) => ({
      name: `${browserName} ${state} — 56 을 붙이지 않는다`,
      async run() {
        const { ctx, page } = await open("sheet", { ua });
        await openSheet(page);
        await page.evaluate(([v, t]) => window.__vv(v, t), [visual, top]);
        await page.waitForTimeout(100);
        const got = await sheetSurface(page);
        await ctx.close();
        const want = { bottom: `${LAYOUT - (top + visual)}px`, maxHeight: `${Math.floor(visual * 0.9)}px` };
        return JSON.stringify(got) === JSON.stringify(want) ? [] : [`${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`];
      },
    })),
  ]),
  {
    name: "body 딤 선언 — html 은 body 원래 바탕 토큰, body 는 딤 토큰(라이트 · 다크) 그대로, 색을 새로 만들지 않는다",
    async run() {
      const block = dimBlock();
      if (!block) return ["src/index.css 에 :root:has( 규칙이 없다"];
      const p = [];
      const decls = [...block.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)].map((m) => `${m[1]}: ${m[2].trim()}`);
      const want = [
        "background-color: var(--color-bg-layer-basement)",
        "background-color: var(--overlay-dim-light)",
        "background-color: var(--overlay-dim-dark)",
      ];
      if (JSON.stringify(decls) !== JSON.stringify(want)) p.push(`선언 ${JSON.stringify(decls)}`);
      // Safari 는 띠에 background-image 를 그리지 않는다(QA 실기기) — 바탕색만 쓴다
      if (/background-image|gradient|#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|color-mix/i.test(block)) p.push("색 리터럴 · 그림 바탕이 있다");
      // 다크 조건은 딤의 dark: 와 같은 .dark(문서 루트) — 이음 변형은 :where(.dark, .dark *)
      if (!indexCss.includes("@custom-variant dark (&:where(.dark, .dark *));")) p.push("이음 dark 변형이 바뀌었다");
      if (!block.includes("& > body:is(.dark, .dark *)")) p.push("다크 규칙의 조건이 딤과 다르다");
      return p;
    },
  },
  {
    name: "html 바탕 조건 — body 원래 바탕은 bg-layer-basement 한 토큰이고, 다른 CSS · 스크립트가 html · body 바탕을 바꾸지 않는다",
    async run() {
      const p = [];
      if (!/\n {2}body \{\s*@apply bg-bg-layer-basement text-fg-neutral;\s*\}/.test(indexCss)) p.push("body 원래 바탕이 bg-layer-basement 가 아니다");
      // 토큰은 라이트(@theme) · 다크([data-theme=dark], .dark) 두 곳에서만 정한다 — html · body 가 같은 값을 받는다
      const defs = cssFiles(resolve(ROOT, "src")).flatMap((f) =>
        [...readFileSync(f, "utf8").matchAll(/--color-bg-layer-basement:\s*([^;]+);/g)].map((m) => m[1]),
      );
      if (JSON.stringify(defs) !== JSON.stringify(["var(--color-gray-200)", "#1a1f2e"])) p.push(`토큰 정의 ${JSON.stringify(defs)}`);
      for (const f of cssFiles(resolve(ROOT, "src"))) {
        const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          const selector = m[1].trim();
          if (!/(^|[\s,>&])(html|body|:root)\b/.test(selector)) continue;
          if (!/background(-color|-image)?\s*:|@apply[^;]*\bbg-/.test(m[2])) continue;
          // 중첩 규칙은 바깥 블록의 선언 뒤에 이어 읽힌다 — 끝이 `& > body…` 인 것이 이 규칙의 body 부분이다
          const allowed =
            f.endsWith("src/index.css") &&
            (selector === "body" || /(^|;)\s*& > body(:is\(\.dark, \.dark \*\))?$/.test(selector) || selector.startsWith(":root:has("));
          if (!allowed) p.push(`${f.replace(ROOT, "")} ${selector.replace(/\s+/g, " ").slice(0, 60)}`);
        }
      }
      const writers = codeFiles(resolve(ROOT, "src")).filter((f) =>
        /(documentElement|body)\.style\.(background|setProperty\(\s*["']background)/.test(readFileSync(f, "utf8")),
      );
      if (writers.length) p.push(`스크립트가 바탕을 바꾼다 ${writers.join(", ")}`);
      // 실제 화면 — 닫힌 동안 html 은 바탕 없음 · body 는 원래 바탕, 열린 동안 html 은 그 원래 바탕(라이트 · 다크)
      const { ctx, page } = await open("dim");
      for (const dark of [false, true]) {
        await setDark(page, dark);
        const closed = await bgColors(page);
        await setDim(page, { sheet: true }, 400);
        const opened = await bgColors(page);
        await setDim(page, { sheet: false }, 400);
        const mode = dark ? "다크" : "라이트";
        if (!plainOf(closed)) p.push(`${mode} 닫힘 ${JSON.stringify(closed)}`);
        if (opened.html !== closed.body) p.push(`${mode} 열린 html ${opened.html} ≠ body 원래 ${closed.body}`);
      }
      await ctx.close();
      return p;
    },
  },
  ...DIM_SURFACES.map(([label, openState, slot]) => ({
    name: `body 딤 — ${label}: 열면 걸고, 닫힘이 시작되면(data-state=closed) 바로 걷는다`,
    async run() {
      const { ctx, page } = await open("dim");
      const p = [];
      if (!plainOf(await bgColors(page))) p.push("아무것도 안 열었는데 걸렸다");
      await setDim(page, openState, 50);
      const parent = await page.evaluate((s) => document.querySelector(`[data-slot=${s}]`)?.parentElement === document.body, slot);
      if (!parent) p.push("딤이 body 바로 아래가 아니다");
      if (!dimmedOf(await bgColors(page))) p.push("열었는데 걸리지 않았다");
      const off = Object.fromEntries(Object.keys(openState).map((k) => [k, false]));
      await setDim(page, off);
      const state = await page.evaluate((s) => document.querySelector(`[data-slot=${s}]`)?.dataset.state ?? "gone", slot);
      const closing = await bgColors(page);
      await page.waitForTimeout(500);
      const gone = await bgColors(page);
      await ctx.close();
      if (state !== "closed") p.push(`닫히는 딤을 못 봤다(${state})`);
      if (!plainOf(closing)) p.push(`닫히는 동안 남았다 ${JSON.stringify(closing)}`);
      if (!plainOf(gone)) p.push(`닫힌 뒤 남았다 ${JSON.stringify(gone)}`);
      return p;
    },
  })),
  {
    name: "body 딤 — 겹친 표면(시트 위 확인창 · 시트 위 시트)은 위 표면이 닫혀도 남고, 마지막 표면이 닫힐 때 걷는다",
    async run() {
      const { ctx, page } = await open("dim");
      const p = [];
      await setDim(page, { sheet: true, ask: true }, 400);
      if (!dimmedOf(await bgColors(page))) p.push("시트 + 확인창에 걸리지 않았다");
      await setDim(page, { ask: false });
      if (!dimmedOf(await bgColors(page))) p.push("확인창이 닫히기 시작하자 걷혔다");
      await page.waitForTimeout(400);
      if (!dimmedOf(await bgColors(page))) p.push("확인창이 닫힌 뒤 걷혔다(시트가 열려 있다)");
      await setDim(page, { inner: true }, 400);
      const twoSheets = await page.locator("[data-slot=bottom-sheet-overlay]").count();
      await setDim(page, { inner: false }, 500);
      if (twoSheets !== 2) p.push(`시트 위 시트 딤 ${twoSheets}개`);
      if (!dimmedOf(await bgColors(page))) p.push("위 시트가 닫히자 걷혔다");
      await setDim(page, { sheet: false });
      if (!plainOf(await bgColors(page))) p.push("마지막 시트가 닫혀도 남았다");
      await ctx.close();
      return p;
    },
  },
  {
    name: "body 딤 — 다크는 다크 딤 토큰, 라이트로 바꾸면 라이트 딤",
    async run() {
      const { ctx, page } = await open("dim");
      await setDark(page, true);
      await setDim(page, { dialog: true }, 300);
      const dark = await bgColors(page);
      await setDark(page, false);
      const light = await bgColors(page);
      await ctx.close();
      const p = [];
      if (!dimmedOf(dark, true)) p.push(`다크 ${JSON.stringify(dark)}`);
      if (dark.dimDark === dark.dimLight) p.push("다크 딤과 라이트 딤이 같다");
      if (!dimmedOf(light)) p.push(`라이트 ${JSON.stringify(light)}`);
      return p;
    },
  },
  {
    name: "body 딤 — 카탈로그 무대 안의 견본(body 바로 아래가 아니다)은 세지 않는다",
    async run() {
      const { ctx, page } = await open("dim");
      await setDim(page, { stage: true }, 300);
      const inStage = await page.evaluate(() => {
        const dim = document.querySelector("[data-slot=bottom-sheet-overlay]");
        return dim?.dataset.state === "open" && dim.parentElement !== document.body;
      });
      const c = await bgColors(page);
      await ctx.close();
      const p = [];
      if (!inStage) p.push("무대 안 견본 딤을 못 찾았다");
      if (!plainOf(c)) p.push(`견본에 걸렸다 ${JSON.stringify(c)}`);
      return p;
    },
  },
  ...[
    ["시트를", { sheet: true }],
    ["서랍을", { panel: true }],
  ].flatMap(([surface, openState]) =>
    [
      ["화면 높이 틀(h-svh)", ""],
      ["화면보다 짧은 틀 — body 상자 밖", "&short"],
    ].flatMap(([frame, query]) =>
    [false, true].map((dark) => ({
      name: `body 딤 — 키보드 없이 ${surface} 연 모습은 규칙을 끈 모습과 픽셀까지 같다(${frame} · ${dark ? "다크" : "라이트"})`,
      async run() {
        const { ctx, page } = await open(`dim${query}`);
        await setDark(page, dark);
        await setDim(page, openState, 600);
        const shot = () => page.screenshot({ caret: "hide", animations: "disabled" });
        const on = await shot();
        const c = await bgColors(page);
        await page.addStyleTag({ content: RULE_OFF });
        const off = await shot();
        await ctx.close();
        const p = [];
        if (!dimmedOf(c, dark)) p.push(`규칙이 걸리지 않았다 ${JSON.stringify(c)}`);
        if (!on.equals(off)) p.push("규칙을 켜고 끈 모습이 다르다");
        return p;
      },
    })),
  )),
  {
    name: "서랍(Side Panel) 딤 — 시트와 같은 범위로 화면 위아래로 한 화면씩 넘친다(inset-0 없음)",
    async run() {
      const { ctx, page } = await open("dim");
      await setDim(page, { panel: true }, 400);
      const got = await page.evaluate(() => {
        const dim = document.querySelector("[data-slot=side-panel-overlay]");
        const r = dim?.getBoundingClientRect();
        return dim && { cls: dim.className, top: Math.round(r.top), bottom: Math.round(r.bottom), corner: document.elementFromPoint(385, 2) === dim };
      });
      await ctx.close();
      if (!got) return ["서랍 딤이 없다"];
      const p = [];
      if (/(^|\s)inset-0(\s|$)/.test(got.cls)) p.push("딤에 inset-0 이 남았다");
      if (!got.cls.includes("-top-[100lvh]")) p.push("딤에 넘침 범위 클래스가 없다");
      if (got.top !== -LAYOUT || got.bottom !== LAYOUT * 2) p.push(`딤 범위 ${got.top}~${got.bottom}`);
      if (!got.corner) p.push("서랍 밖 귀퉁이를 누르면 딤이 아니다");
      return p;
    },
  },
  {
    name: "서랍 닫힌 직후 — 나가는 딤 · 패널은 누름을 흘리고 body 막기가 풀리며, 다른 자리 첫 탭은 바로 닿는다",
    async run() {
      const { ctx, page } = await open("dim");
      await setDim(page, { panel: true }, 400);
      const close = await page.locator("[data-slot=side-panel-close]").boundingBox();
      const behind = await page.locator("[data-check=behind]").boundingBox();
      const blockedWhileOpen = await page.evaluate(() => document.body.style.pointerEvents);
      await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2);
      const closing = await page.evaluate(() => {
        const dim = document.querySelector("[data-slot=side-panel-overlay]");
        const panel = document.querySelector("[data-slot=side-panel-content]");
        return {
          dimState: dim?.dataset.state,
          dim: dim && getComputedStyle(dim).pointerEvents,
          panel: panel && getComputedStyle(panel).pointerEvents,
          body: document.body.style.pointerEvents,
        };
      });
      // 다른 자리 — 서랍이 나가는 자리 밑(왼쪽 아래)의 뒤 화면 단추를 곧바로 누른다
      await page.mouse.click(behind.x + 40, behind.y + behind.height / 2);
      const clicks = await page.evaluate(() => window.__check.behindClicks);
      await ctx.close();
      const p = [];
      if (blockedWhileOpen !== "none") p.push(`열린 동안 body 막기가 없다(${blockedWhileOpen})`);
      if (closing.dimState !== "closed") p.push(`닫히는 딤을 못 봤다(${closing.dimState})`);
      if (closing.dim !== "none") p.push(`닫히는 딤 pointer-events ${closing.dim}`);
      if (closing.panel !== "none") p.push(`닫히는 패널 pointer-events ${closing.panel}`);
      if (closing.body === "none") p.push("body 막기가 남았다");
      if (clicks !== 1) p.push(`닫자마자 누른 뒤 화면 단추가 ${clicks}번 눌렸다`);
      return p;
    },
  },
  {
    name: "서랍 닫힌 직후 — 닫은 자리 따닥의 두 번째 탭만 삼키고, 그다음 누름은 통과한다",
    async run() {
      const { ctx, page } = await open("dim");
      await page.evaluate(() => {
        window.__docClicks = 0;
        document.addEventListener("click", (e) => {
          if (e.detail > 0) window.__docClicks += 1;
        });
      });
      await setDim(page, { panel: true }, 400);
      const close = await page.locator("[data-slot=side-panel-close]").boundingBox();
      const x = close.x + close.width / 2;
      const y = close.y + close.height / 2;
      await page.mouse.click(x, y);
      const afterClose = await page.evaluate(() => window.__docClicks);
      await page.mouse.click(x, y); // 따닥의 두 번째 — 삼킨다
      const afterSecond = await page.evaluate(() => window.__docClicks);
      await page.mouse.click(x, y); // 그다음 — 통과
      const afterThird = await page.evaluate(() => window.__docClicks);
      await ctx.close();
      const p = [];
      if (afterSecond !== afterClose) p.push("같은 자리 두 번째 탭이 뒤 화면에 닿았다");
      if (afterThird !== afterSecond + 1) p.push("세 번째 탭까지 삼켰다");
      return p;
    },
  },
  {
    name: "닫힌 직후 — 내려가는 딤 · 시트는 누름을 흘리고 body 막기가 풀리며, 다른 자리 첫 탭은 바로 닿는다",
    async run() {
      const { ctx, page } = await open("sheet", { width: 1280 });
      await openSheet(page);
      const close = await page.locator("[data-slot=bottom-sheet-close]").boundingBox();
      const behind = await page.locator("[data-check=behind]").boundingBox();
      await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2);
      const closing = await page.evaluate(() => {
        const dim = [...document.querySelectorAll("div")].find((d) => d.className.includes("-top-[100lvh]"));
        const sheet = document.querySelector("[role=dialog]");
        return {
          dim: dim && getComputedStyle(dim).pointerEvents,
          dimState: dim?.dataset.state,
          sheet: sheet && getComputedStyle(sheet).pointerEvents,
          body: document.body.style.pointerEvents,
        };
      });
      // 다른 자리(아래 뒤 화면 단추)를 곧바로 누른다
      await page.mouse.click(behind.x + 40, behind.y + behind.height / 2);
      const clicks = await page.evaluate(() => window.__check.behindClicks);
      await ctx.close();
      const p = [];
      if (closing.dimState !== "closed") p.push(`닫히는 딤을 못 봤다(${closing.dimState}) — 모션이 너무 빨리 끝났다`);
      if (closing.dim !== "none") p.push(`닫히는 딤 pointer-events ${closing.dim}`);
      if (closing.sheet && closing.sheet !== "none") p.push(`닫히는 시트 pointer-events ${closing.sheet}`);
      if (closing.body === "none") p.push("body 막기가 남았다");
      if (clicks !== 1) p.push(`닫자마자 누른 뒤 화면 단추가 ${clicks}번 눌렸다`);
      return p;
    },
  },
  {
    name: "닫힌 직후 — 닫은 자리 따닥의 두 번째 탭만 삼키고, 그다음 누름 · 키보드 click 은 통과한다",
    async run() {
      const { ctx, page } = await open("sheet", { width: 1280 });
      await page.evaluate(() => {
        window.__docClicks = 0;
        document.addEventListener("click", (e) => {
          if (e.detail > 0) window.__docClicks += 1;
        });
      });
      await openSheet(page);
      const close = await page.locator("[data-slot=bottom-sheet-close]").boundingBox();
      const x = close.x + close.width / 2;
      const y = close.y + close.height / 2;
      await page.mouse.click(x, y);
      const afterClose = await page.evaluate(() => window.__docClicks);
      await page.mouse.click(x, y); // 따닥의 두 번째 — 삼킨다
      const afterSecond = await page.evaluate(() => window.__docClicks);
      await page.mouse.click(x, y); // 그다음 — 통과
      const afterThird = await page.evaluate(() => window.__docClicks);
      await ctx.close();
      const p = [];
      if (afterSecond !== afterClose) p.push("같은 자리 두 번째 탭이 뒤 화면에 닿았다");
      if (afterThird !== afterSecond + 1) p.push("세 번째 탭까지 삼켰다");
      return p;
    },
  },
  // 담다 app-history.test 와 같은 두 때 — ① 닫은 정리가 되돌림을 예약한 같은 틱(history.go 전) ② history.go 가 걸린 뒤(popstate 전).
  // 두 때 모두 같은 곳으로 두 번 옮기라 한다(아직 화면이 그대로라 탭을 한 번 더 누름) — 한 번만 옮겨야 한다.
  ...[
    ["닫은 같은 틱(되돌림 예약 전)", "microtask"],
    ["history.go 가 걸린 뒤(popstate 전)", "go"],
  ].map(([when, hook]) => ({
    name: `히스토리 — 시트를 [×] 로 닫고 ${when} 옮겨도 옮긴 화면 · 닫은 칸 없음 · 뒤로 가기는 앞 화면 · 두 번 눌러도 한 번`,
    async run() {
      const { ctx, page, errors } = await open("sheet");
      const start = await page.evaluate(() => ({ len: history.length, path: location.pathname }));
      await openSheet(page);
      const opened = await page.evaluate(() => ({ len: history.length, flag: history.state?.grooOverlayBack === true }));
      await page.evaluate((hookName) => {
        let fired = false;
        const move = () => {
          if (fired) return;
          fired = true;
          window.__check.navigate("/b");
          window.__check.navigate("/b");
        };
        if (hookName === "go") {
          const go = history.go.bind(history);
          history.go = (d) => {
            go(d);
            move();
          };
        } else {
          const qm = window.queueMicrotask.bind(window);
          window.queueMicrotask = (cb) => {
            qm(cb);
            move();
          };
        }
        document.querySelector("[data-slot=bottom-sheet-close]").click();
      }, hook);
      await page.waitForTimeout(1500);
      const moved = await page.evaluate(() => ({
        len: history.length,
        path: location.pathname,
        shown: document.querySelector("[data-check=path]")?.textContent,
        flag: history.state?.grooOverlayBack === true,
      }));
      await page.goBack();
      await page.waitForTimeout(300);
      const back = await page.evaluate(() => ({ path: location.pathname, flag: history.state?.grooOverlayBack === true }));
      await ctx.close();
      const p = [];
      if (!opened.flag || opened.len !== start.len + 1) p.push(`열 때 칸을 쌓지 않았다 ${JSON.stringify(opened)}`);
      if (moved.path !== "/b" || moved.shown !== "/b") p.push(`옮긴 화면이 아니다 ${JSON.stringify(moved)}`);
      if (moved.flag) p.push("닫은 시트 칸에 서 있다");
      if (moved.len !== start.len + 1) p.push(`히스토리 길이 ${moved.len}(처음 ${start.len}) — 닫은 칸이 남았거나 두 번 옮겼다`);
      if (back.path !== start.path || back.flag) p.push(`뒤로 가기가 ${JSON.stringify(back)}`);
      if (errors.length) p.push(errors.join(" / "));
      return p;
    },
  })),
  {
    name: "히스토리 — 닫고 머문 뒤 앞으로 가기를 눌러도 시트가 되살아나지 않는다",
    async run() {
      const { ctx, page } = await open("sheet");
      await openSheet(page);
      await page.locator("[data-slot=bottom-sheet-close]").click();
      await page.waitForTimeout(600);
      await page.goForward();
      await page.waitForTimeout(400);
      const path = await page.evaluate(() => location.pathname);
      const reopened = await page.locator("[data-slot=bottom-sheet-close]").count();
      await ctx.close();
      const p = [];
      if (reopened) p.push("앞으로 가기로 시트가 다시 열렸다");
      if (path !== HARNESS) p.push(`주소가 바뀌었다(${path})`);
      return p;
    },
  },
  {
    name: "화면 경계 — 그리다 멈추면 흰 화면 대신 \"문제가 생겼어요\" + [다시 시도]",
    async run() {
      const { ctx, page } = await open("boundary-error");
      const shown = await page
        .getByText("문제가 생겼어요")
        .first()
        .waitFor({ timeout: 8000 })
        .then(() => true, () => false);
      const retry = await page.getByRole("button", { name: "다시 시도" }).count();
      await ctx.close();
      return shown && retry ? [] : [`실패 화면 ${shown} · 다시 시도 ${retry}`];
    },
  },
  {
    name: "화면 경계 — 코드 조각 받기 실패는 한 번만 새로 고치고, 또 실패하면 실패 화면",
    async run() {
      const { ctx, page } = await open("boundary-chunk");
      // 첫 실패 → 새로 고침 1회 → 다시 실패(10초 안) → 실패 화면
      const shown = await page
        .getByText("문제가 생겼어요")
        .first()
        .waitFor({ timeout: 8000 })
        .then(() => true, () => false);
      const marked = await page.evaluate(() => sessionStorage.getItem("groo:chunk-reload-at"));
      const navs = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type);
      await ctx.close();
      const p = [];
      if (!marked) p.push("새로 고침 표식이 없다");
      if (navs !== "reload") p.push(`새로 고치지 않았다(${navs})`);
      if (!shown) p.push("두 번째 실패에 실패 화면이 안 떴다");
      return p;
    },
  },
  // ── 키보드가 뜬 채 닫기(담다 #631 — close-after-keyboard.test · release-press.test · app-history.test 키보드 경로) ──
  ...KEYBOARD_CASES(),
  {
    name: "Tooltip — 누른 뒤 스크립트가 옮긴 초점에는 열지 않고, 키보드 초점에는 연다",
    async run() {
      const { ctx, page } = await open("tooltip", { width: 1280 });
      await page.locator("[data-check=press]").click();
      await page.evaluate(() => document.querySelector("[data-check=trigger]").focus());
      await page.waitForTimeout(800);
      const afterPointer = await page.locator("[role=tooltip]").count();
      await page.evaluate(() => document.querySelector("[data-check=press]").focus());
      await page.keyboard.press("Tab");
      await page.waitForTimeout(800);
      const afterKeyboard = await page.locator("[role=tooltip]").count();
      await ctx.close();
      const p = [];
      if (afterPointer) p.push("손가락으로 누른 뒤 옮긴 초점에 말풍선이 열렸다");
      if (!afterKeyboard) p.push("키보드 초점에 말풍선이 안 열렸다");
      return p;
    },
  },
  ...[
    { state: "(A)", visual: 384, top: 274 },
    { state: "(B)", visual: 484, top: 0 },
  ].flatMap(({ state, visual, top }) => [
    ["iPhone 사파리 26", IOS26, 56],
    ["iPhone 크롬", IOS26_CHROME, 0],
    ["안드로이드 크롬", ANDROID_CHROME, 0],
  ].map(([browserName, ua, extra]) => ({
    name: `Snackbar ${browserName} ${state} — 키보드 위 자리 = 보이는 영역 아래 끝${extra ? " 에서 56 위" : ""}`,
    async run() {
      const { ctx, page } = await open("snackbar", { ua });
      const avoid = () =>
        page.evaluate(() =>
          parseFloat(document.querySelector("[data-slot=snackbar-region]")?.style.getPropertyValue("--snackbar-avoid") || "0"),
        );
      const idle = await avoid();
      await page.evaluate(([v, t]) => window.__vv(v, t), [visual, top]);
      await page.waitForTimeout(100);
      const raised = await avoid();
      await page.evaluate((h) => window.__vv(h, 0), LAYOUT);
      await page.waitForTimeout(100);
      const lowered = await avoid();
      await ctx.close();
      const want = LAYOUT - (top + visual) + extra;
      const p = [];
      if (idle !== 0) p.push(`키보드 없을 때 ${idle}`);
      if (raised !== want) p.push(`키보드 위 ${raised} ≠ ${want}`);
      if (lowered !== 0) p.push(`키보드를 내려도 ${lowered}`);
      return p;
    },
  }))),

  // ── 머리 단추는 제목 첫 줄 가운데(담다 #652 header-button-position.test · groo-design #263) ──
  // 닫기 · ⋮ · ← 는 px 그대로이고, 글자를 키워 제목 줄이 높아지면 그 절반만큼 따라 내려간다 — 300%(처음부터 · 뜬 뒤)에서 단추 가운데와
  // 제목 첫 줄 가운데의 거리가 100% 와 같고(0.5 이하), 단추 크기도 같다. 이음에만 있는 옆 패널(레시피 셈)도 같다
  ...[
    { surface: "dialog", buttons: ["dialog-close"] },
    { surface: "dialog-back", buttons: ["dialog-close", "dialog-back", "action"] },
    { surface: "sheet", buttons: ["bottom-sheet-close", "bottom-sheet-back"] },
    { surface: "popover", buttons: ["popover-close"] },
    { surface: "bubble", buttons: ["help-bubble-close"] },
    { surface: "panel", buttons: ["side-panel-close"] },
  ].flatMap(({ surface, buttons }) =>
    [false, true].map((live) => ({
      name: `머리 단추 ${surface} · 300% ${live ? "뜬 뒤" : "처음부터"} — ${buttons.join(" · ")} 가 제목 첫 줄 가운데를 따라 내려가고 크기는 그대로`,
      async run() {
        const measure = async (font, live) => {
          const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width: 390, height: LAYOUT } });
          const page = await ctx.newPage();
          const errors = [];
          page.on("pageerror", (e) => errors.push(e.message));
          await page.goto(`${base}${HARNESS}?scene=header&surface=${surface}${font !== 1 && !live ? `&font=${font}` : ""}`);
          await page.locator('[data-slot$="-title"]').first().waitFor();
          await page.waitForTimeout(450);
          if (live) {
            await page.evaluate((f) => {
              document.documentElement.style.fontSize = `${f * 100}%`;
            }, font);
            await page.waitForTimeout(300);
          }
          const m = await page.evaluate((names) => {
            const title = document.querySelector('[data-slot$="-title"]');
            const range = document.createRange();
            range.selectNodeContents(title);
            const lines = [...range.getClientRects()].filter((r) => r.width > 0);
            const first = lines.reduce((a, b) => (b.top < a.top ? b : a));
            const lh = parseFloat(getComputedStyle(title).lineHeight);
            const titleTop = title.getBoundingClientRect().top;
            const titleCenter = titleTop + lh / 2;
            const out = { lines: new Set(lines.map((r) => Math.round(r.top))).size, firstTop: first.top, titleTop };
            for (const n of names) {
              const el = document.querySelector(`[data-slot="${n}"]`) ?? document.querySelector(`[data-check="${n}"]`);
              if (!el) {
                out[n] = null;
                continue;
              }
              const r = el.getBoundingClientRect();
              out[n] = { center: (r.top + r.bottom) / 2 - titleCenter, w: Math.round(r.width), h: Math.round(r.height) };
            }
            return out;
          }, buttons);
          await ctx.close();
          return { m, errors };
        };
        const a = await measure(1, false);
        const b = await measure(3, live);
        const p = [...a.errors, ...b.errors];
        if (b.m.lines < 2) p.push(`300% 에서 제목이 ${b.m.lines} 줄 — 두 줄 이상이어야 판정이 뜻이 있다`);
        for (const n of buttons) {
          const x = a.m[n];
          const y = b.m[n];
          if (!x || !y) {
            p.push(`${n} 가 없다`);
            continue;
          }
          if (Math.abs(x.center - y.center) > 0.5) p.push(`${n} 가운데 − 제목 첫 줄 가운데 ${x.center.toFixed(1)} → ${y.center.toFixed(1)}`);
          if (x.w !== y.w || x.h !== y.h) p.push(`${n} 크기 ${x.w}×${x.h} → ${y.w}×${y.h}`);
        }
        return p;
      },
    })),
  ),

  // ── 버튼 라벨은 한 줄 "…"(담다 #652 button.test · responsive-pair.test · groo-design #263 button.md "글자 크기 설정") ──
  ...[false, true].map((live) => ({
    name: `긴 라벨 · 300% ${live ? "뜬 뒤" : "처음부터"} — 버튼은 자리보다 넓어지지 않고 라벨은 한 줄 "…" · 짝 버튼은 쌓이고(주 버튼 위) "…" · 대화상자 바닥은 주 버튼이 위로 쌓인다`,
    async run() {
      const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width: 390, height: LAYOUT } });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}${HARNESS}?scene=label${live ? "" : "&font=3"}`);
      await page.locator("[data-check=foot-main]").waitFor();
      await page.waitForTimeout(450);
      if (live) {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "300%";
        });
        await page.waitForTimeout(300);
      }
      const m = await page.evaluate(() => {
        const label = (btn) => {
          const span = btn.querySelector("[data-slot=button-label]");
          const r = span?.getBoundingClientRect();
          const lh = span ? parseFloat(getComputedStyle(span).lineHeight) : 0;
          return span
            ? { lines: Math.round(r.height / lh), cut: span.scrollWidth > span.clientWidth + 0.5, ellipsis: getComputedStyle(span).textOverflow, text: btn.textContent }
            : null;
        };
        const rect = (sel) => document.querySelector(sel).getBoundingClientRect();
        const long = document.querySelector("[data-check=long]");
        const pair = document.querySelector("[data-check=pair] [data-slot=responsive-pair]");
        const main = document.querySelector("[data-check=pair-main]");
        const cancel = pair.firstElementChild;
        return {
          long: { label: label(long), w: rect("[data-check=long]").width, slot: rect("[data-check=slot]").width },
          pair: { label: label(main), mainTop: main.getBoundingClientRect().top, cancelTop: cancel.getBoundingClientRect().top, mainW: main.getBoundingClientRect().width, pairW: pair.getBoundingClientRect().width },
          foot: { mainTop: rect("[data-check=foot-main]").top, cancelTop: rect("[data-check=foot-cancel]").top, main: label(document.querySelector("[data-check=foot-main]")) },
          fontSize: getComputedStyle(document.documentElement).fontSize,
        };
      });
      await ctx.close();
      const p = [...errors];
      if (m.fontSize !== "48px") p.push(`문서 글자 ${m.fontSize}`);
      const L = m.long;
      if (!L.label) p.push("긴 라벨에 라벨 span 이 없다");
      else {
        if (L.label.lines !== 1) p.push(`긴 라벨 ${L.label.lines} 줄`);
        if (!L.label.cut || L.label.ellipsis !== "ellipsis") p.push(`긴 라벨이 "…" 로 줄지 않는다(${L.label.ellipsis})`);
        if (L.label.text !== "엑셀 파일로 모든 휴가 내역을 내보내고 메일로 받기") p.push("라벨 글이 DOM 에 그대로가 아니다");
      }
      if (L.w > L.slot + 0.5) p.push(`버튼 ${L.w.toFixed(1)} 이 자리 ${L.slot} 보다 넓다`);
      const P = m.pair;
      if (!(P.mainTop < P.cancelTop)) p.push("짝 버튼이 쌓이지 않았거나 주 버튼이 아래다");
      if (P.mainW > P.pairW + 0.5) p.push(`짝 주 버튼 ${P.mainW.toFixed(1)} 이 짝 폭 ${P.pairW.toFixed(1)} 보다 넓다`);
      if (!P.label || P.label.lines !== 1 || !P.label.cut) p.push(`짝 주 버튼 라벨이 한 줄 "…" 가 아니다 ${JSON.stringify(P.label)}`);
      if (!(m.foot.mainTop < m.foot.cancelTop)) p.push("대화상자 바닥이 쌓이지 않았거나 주 버튼이 아래다");
      if (m.foot.main && m.foot.main.lines !== 1) p.push(`바닥 주 버튼 라벨 ${m.foot.main.lines} 줄`);
      return p;
    },
  })),


  // ── 시트 바닥 왼쪽 [삭제] 는 글자만큼(groo-design #268 — bottom-sheet.md "머리 · 본문 · 바닥" · 코드, 담다 responsive-pair.test) ──
  {
    name: '시트 바닥 [삭제](data-fit="content") — 글 폭이고 주 버튼이 남은 폭, 주 버튼이 들지 않으면 위로 쌓이고 [삭제] 는 아래 왼쪽 글 폭, 혼자면 왼쪽 글 폭',
    async run() {
      const { ctx, page, errors } = await open("fit");
      await page.locator("[data-check=fit-alone] [data-check=del]").waitFor();
      const m = await page.evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { l: r.left, r: r.right, t: r.top, w: r.width };
        };
        const of = (name) => {
          const row = document.querySelector(`[data-check=${name}]`);
          const del = row.querySelector("[data-check=del]");
          const main = row.querySelector("[data-check=main]");
          const cs = getComputedStyle(row);
          return {
            row: { l: row.getBoundingClientRect().left + parseFloat(cs.paddingLeft), r: row.getBoundingClientRect().right - parseFloat(cs.paddingRight) },
            del: box(del),
            // 글 폭 — 버튼이 늘지 않았으면 상자 폭이 내용 폭과 같다(max-content)
            delContent: (() => {
              const c = del.cloneNode(true);
              c.style.cssText = "position:absolute;visibility:hidden;width:max-content;flex:none";
              document.body.appendChild(c);
              const w = c.getBoundingClientRect().width;
              c.remove();
              return w;
            })(),
            main: main ? box(main) : null,
          };
        };
        return { row: of("fit-row"), stack: of("fit-stack"), alone: of("fit-alone") };
      });
      await ctx.close();
      const p = [...errors];
      const near = (a, b) => Math.abs(a - b) <= 0.5;
      for (const [n, x] of Object.entries(m)) {
        if (!near(x.del.w, x.delContent)) p.push(`${n} [삭제] 폭 ${x.del.w.toFixed(1)} — 글 폭 ${x.delContent.toFixed(1)} 이어야`);
        if (!near(x.del.l, x.row.l)) p.push(`${n} [삭제] 가 바닥 왼쪽에 있지 않다(${x.del.l.toFixed(1)} · ${x.row.l.toFixed(1)})`);
      }
      const R = m.row;
      if (!near(R.del.t, R.main.t)) p.push("짧은 [저장] 이 [삭제] 와 한 줄이 아니다");
      if (!near(R.main.l, R.del.r + 8) || !near(R.main.r, R.row.r)) p.push(`[저장] 이 남은 폭을 채우지 않는다(${R.main.l.toFixed(1)}~${R.main.r.toFixed(1)})`);
      const S = m.stack;
      if (!(S.main.t < S.del.t)) p.push("남은 폭에 들지 않는 주 버튼이 위로 쌓이지 않았다");
      if (!near(S.main.l, S.row.l) || !near(S.main.r, S.row.r)) p.push(`쌓인 주 버튼이 폭 전체가 아니다(${S.main.l.toFixed(1)}~${S.main.r.toFixed(1)})`);
      return p;
    },
  },
  {
    name: '화면의 시트 · 반응형 대화상자 바닥에 둔 ghost critical(삭제 · 빼기 · 신청 취소)은 data-fit="content" — 옛 반 폭 덮기(grow-0 · basis-auto 손질)는 0',
    async run() {
      const p = [];
      let seen = 0;
      for (const file of codeFiles(resolve(ROOT, "src"))) {
        if (/[\\/]shared[\\/]ds[\\/]|\.demo\./.test(file)) continue;
        const src = readFileSync(file, "utf8");
        for (const f of src.matchAll(/<(ResponsiveDialogFooter|BottomSheetFooter)(?=[\s>])[\s\S]*?<\/\1>/g)) {
          for (const b of f[0].matchAll(/<Button\b[\s\S]*?>/g)) {
            if (!/ghostColor=['"]critical['"]/.test(b[0])) continue;
            seen += 1;
            if (!/data-fit=['"]content['"]/.test(b[0])) p.push(`${file.slice(ROOT.length + 1)}:${src.slice(0, f.index + b.index).split("\n").length} data-fit 없음`);
          }
        }
        if (/grow-0[^'"]*basis-auto|basis-auto[^'"]*grow-0/.test(src)) p.push(`${file.slice(ROOT.length + 1)} 반 폭을 손으로 덮는 grow-0 · basis-auto`);
      }
      if (seen < 5) p.push(`바닥 ghost critical 을 ${seen} 개만 찾았다 — 찾는 식이 깨졌다`);
      return p;
    },
  },
  {
    // dialog.md "머리 · 본문 · 바닥"(대화상자 바닥은 Button small 36) · button.md 모달 footer(삭제는 왼쪽) · bottom-sheet.md(시트 바닥은 large 48).
    // 크기는 바닥(ResponsiveDialogFooter)이 표면에 맞춰 준다 — 버튼이 size 를 직접 쥐면 1280 이상 대화상자에서도 48 로 남는다(일정 · 업무 보고 폼 · 일정 상세가 이 모양이었다).
    // 대화상자 바닥은 오른쪽 정렬이라 [삭제] 를 왼쪽에 두려면 mr-auto 가 있어야 한다(시트 바닥에서는 주 버튼이 남은 폭을 채워 0 이 된다).
    // 시트에서만 그리는 [삭제](`sheet &&` 로 거른 공휴일 · 공지 · 업무 코드 폼)는 대화상자에 오지 않으니 보지 않는다.
    name: '반응형 대화상자 바닥의 ghost critical 은 size 를 직접 주지 않고(바닥이 정한다 — 대화상자 36 · 시트 48) mr-auto 로 왼쪽에 선다',
    async run() {
      const p = [];
      let seen = 0;
      for (const file of codeFiles(resolve(ROOT, "src"))) {
        if (/[\\/]shared[\\/]ds[\\/]|\.demo\./.test(file)) continue;
        const src = readFileSync(file, "utf8");
        for (const f of src.matchAll(/<ResponsiveDialogFooter(?=[\s>])[\s\S]*?<\/ResponsiveDialogFooter>/g)) {
          for (const b of f[0].matchAll(/<Button\b[\s\S]*?>/g)) {
            if (!/ghostColor=['"]critical['"]/.test(b[0])) continue;
            const before = f[0].slice(0, b.index);
            if (/\bsheet\s*&&/.test(before.slice(before.lastIndexOf("{")))) continue;
            seen += 1;
            const at = `${file.slice(ROOT.length + 1)}:${src.slice(0, f.index + b.index).split("\n").length}`;
            if (/\ssize=/.test(b[0])) p.push(`${at} size 를 직접 줌 — 대화상자에서도 그 크기로 남는다`);
            if (!/className=['"][^'"]*\bmr-auto\b/.test(b[0])) p.push(`${at} mr-auto 없음 — 대화상자 바닥에서 왼쪽에 서지 않는다`);
          }
        }
      }
      if (seen < 4) p.push(`대화상자에 오는 바닥 ghost critical 을 ${seen} 개만 찾았다 — 찾는 식이 깨졌다`);
      return p;
    },
  },

  // ── 옆 패널 · 대화상자 · 시트 바닥 버튼은 바닥의 바로 아래 자식(groo-design side-panel.md "바닥" — Button small 36 을 오른쪽으로 모은다) ──
  // 바닥은 withButtonSize 로 크기를 주지 않은 바로 아래 자식에만 size 를 준다. 버튼을 span · div 로 묶으면 크기를 못 받아 기본 40 으로 남는다
  // (홈 편집 옆 패널의 [취소] · [저장] 이 그랬다). 왼쪽에 둘 보조 버튼은 래퍼 대신 그 버튼에 mr-auto.
  {
    name: '홈 편집 옆 패널 바닥 — [처음 모양으로] · [취소] · [저장] 이 래퍼 없이 바닥의 바로 아래 자식이고 높이 36, [처음 모양으로] 만 왼쪽',
    async run() {
      const { ctx, page, errors } = await open("home-edit", { width: 1440 });
      await page.locator("[data-slot=side-panel-footer] [data-edit-reset]").waitFor();
      const m = await page.evaluate(() => {
        const foot = document.querySelector("[data-slot=side-panel-footer]");
        const fr = foot.getBoundingClientRect();
        const cs = getComputedStyle(foot);
        return {
          foot: { l: fr.left + parseFloat(cs.paddingLeft), r: fr.right - parseFloat(cs.paddingRight) },
          kids: [...foot.children].map((el) => {
            const r = el.getBoundingClientRect();
            return { tag: el.tagName, text: el.textContent.trim(), reset: el.hasAttribute("data-edit-reset"), h: r.height, l: r.left, r: r.right };
          }),
        };
      });
      await ctx.close();
      const p = [...errors];
      const near = (a, b) => Math.abs(a - b) <= 0.5;
      const k = m.kids;
      if (k.length !== 3) p.push(`바닥 바로 아래 자식이 ${k.length} 개(${k.map((x) => x.tag).join(" · ")}) — 버튼 셋이어야`);
      for (const x of k) {
        if (x.tag !== "BUTTON") p.push(`바닥 바로 아래 자식 ${x.tag}(${x.text}) — 버튼을 래퍼로 묶었다`);
        else if (!near(x.h, 36)) p.push(`[${x.text}] 높이 ${x.h.toFixed(1)} — 36 이어야`);
      }
      if (k.length === 3) {
        const [reset, cancel, save] = k;
        if (!reset.reset) p.push("첫 자식이 [처음 모양으로] 가 아니다");
        if (!near(reset.l, m.foot.l)) p.push(`[처음 모양으로] 가 바닥 왼쪽에 있지 않다(${reset.l.toFixed(1)} · ${m.foot.l.toFixed(1)})`);
        if (!near(save.r, m.foot.r)) p.push(`[저장] 이 바닥 오른쪽 끝에 있지 않다(${save.r.toFixed(1)} · ${m.foot.r.toFixed(1)})`);
        if (!near(cancel.r + 8, save.l)) p.push(`[취소] · [저장] 사이가 8 이 아니다(${(save.l - cancel.r).toFixed(1)})`);
      }
      return p;
    },
  },
  // ── 비밀번호 바꾸기 대화상자 — 확인 칸의 오류는 그 칸의 Field 오류(groo-design field.md "제출과 검증" · 접근성 WCAG 3.3.1 · 1.3.1) ──
  // 불일치 글을 칸 밖(PasswordMatch)에 따로 그리고 칸은 미입력일 때만 invalid 로 두면, 글은 보여도 칸에 aria-invalid 가 없어
  // 화면 읽기 프로그램이 칸을 오류로 읽지 못한다(QA 2026-12-03). 비밀번호 확인은 칸을 떠날 때 알리고 입력 중엔 띄우지 않는다
  {
    name: "비밀번호 바꾸기 — 새 비밀번호 · 확인이 다르면 확인 칸이 오류(aria-invalid · aria-describedby → 오류 글 · 빨간 테두리), 떠날 때 알리고 고치면 걷힌다",
    async run() {
      const { ctx, page, errors } = await open("password-change", { width: 1440 });
      const MISMATCH = "비밀번호가 일치하지 않습니다.";
      const current = page.getByLabel("현재 비밀번호", { exact: true });
      const next = page.getByLabel("새 비밀번호", { exact: true });
      const confirm = page.getByLabel("새 비밀번호 확인", { exact: true });
      await confirm.waitFor();
      // 칸의 오류 상태 — aria-invalid · aria-describedby 가 가리키는 글 · Field 의 data-invalid · 칸 테두리(안쪽 2px)
      const read = () =>
        confirm.evaluate((el) => {
          const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
          const described = ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? `(없는 id ${id})`);
          const field = el.closest("[data-slot=field]");
          return { invalid: el.getAttribute("aria-invalid"), described, fieldInvalid: field?.hasAttribute("data-invalid") ?? false };
        });
      const p = [...errors];
      const expectInvalid = (m, when) => {
        if (m.invalid !== "true") p.push(`${when}: 확인 칸 aria-invalid=${m.invalid} — "true" 여야`);
        if (!m.described.some((s) => s.includes(MISMATCH))) p.push(`${when}: 확인 칸 aria-describedby 가 오류 글을 가리키지 않는다(${JSON.stringify(m.described)})`);
        if (!m.fieldInvalid) p.push(`${when}: 확인 칸 Field 에 data-invalid 가 없다(오류 모양이 안 걸린다)`);
      };
      const expectValid = (m, when) => {
        if (m.invalid === "true") p.push(`${when}: 확인 칸 aria-invalid="true" — 아직 오류가 아니어야`);
        if (m.described.some((s) => s.includes(MISMATCH))) p.push(`${when}: 불일치 글이 아직 보인다`);
      };

      await current.fill("current-pw1!");
      await next.fill("next-pw-12!");
      await confirm.fill("next-pw-13!");
      // 입력 중(칸을 떠나기 전)에는 띄우지 않는다
      expectValid(await read(), "입력 중");
      await confirm.press("Tab");
      const left = await read();
      expectInvalid(left, "확인 칸을 떠난 뒤");
      // 불일치 글이 칸 밖에 따로 서지 않는다 — 확인 칸 Field 안(꼬리의 오류 글 · 화면 밖 알림 자리)에만
      const outside = await confirm.evaluate((el, text) => {
        const field = el.closest("[data-slot=field]");
        return [...document.querySelectorAll("p, span, div")].filter(
          (n) => n.children.length === 0 && n.textContent.trim() === text && !field?.contains(n),
        ).length;
      }, MISMATCH);
      if (outside) p.push(`불일치 글이 확인 칸 Field 밖에 ${outside} 번 그려진다 — 칸의 오류 글 하나여야`);

      // 고치면(같은 값) 걷힌다 — 오류가 붙은 칸은 고치는 동안 다시 본다
      await confirm.fill("next-pw-12!");
      expectValid(await read(), "확인 칸을 같은 값으로 고친 뒤");

      // 저장을 눌러도 같다 — 새 비밀번호를 바꿔 다시 어긋나게 한 뒤 [저장]
      await next.fill("next-pw-99!");
      await page.getByRole("button", { name: "저장", exact: true }).click();
      const submitted = await read();
      expectInvalid(submitted, "다른 값으로 [저장] 누른 뒤");
      // 오류 모양 — 칸 상자(text-input)가 data-invalid 를 받고 안쪽 테두리(::after)가 stroke-critical-solid(색 전환 d2 가 끝난 뒤 잰다)
      await page.waitForTimeout(400);
      const frame = await confirm.evaluate((el) => {
        const root = el.closest("[data-slot=text-input]");
        const probe = document.createElement("div");
        probe.style.color = "var(--color-stroke-critical-solid)";
        document.body.append(probe);
        const critical = getComputedStyle(probe).color;
        probe.remove();
        return { invalid: root?.hasAttribute("data-invalid") ?? false, border: root ? getComputedStyle(root, "::after").borderTopColor : null, critical };
      });
      if (!frame.invalid) p.push("확인 칸 상자(text-input)에 data-invalid 가 없다");
      else if (frame.border !== frame.critical) p.push(`확인 칸 테두리 ${frame.border} — 오류 색 ${frame.critical} 이어야`);

      // 새 비밀번호를 확인과 같게 고치면 확인 칸 오류도 걷힌다(교차 칸 다시 보기)
      await next.fill("next-pw-12!");
      expectValid(await read(), "새 비밀번호를 확인과 같게 고친 뒤");
      await ctx.close();
      return p;
    },
  },
  // 맞음은 설명 자리에 글로 — 테두리 · 글자를 초록으로 바꾸지 않는다(groo-design field.md "맞음을 알릴 때"). 오류가 있으면 오류가 그 자리를 대신한다
  {
    name: "비밀번호 바꾸기 — 확인이 새 비밀번호와 같으면 확인 칸 설명 자리에 \"일치합니다\"(aria-describedby · 설명 색 · 테두리 그대로), 다르면 오류로 바뀐다",
    async run() {
      const { ctx, page, errors } = await open("password-change", { width: 1440 });
      const HINT = "비밀번호가 일치합니다.";
      const MISMATCH = "비밀번호가 일치하지 않습니다.";
      const next = page.getByLabel("새 비밀번호", { exact: true });
      const confirm = page.getByLabel("새 비밀번호 확인", { exact: true });
      await confirm.waitFor();
      const read = () =>
        confirm.evaluate((el, hint) => {
          const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
          const described = ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? "");
          const field = el.closest("[data-slot=field]");
          const hintEl = [...field.querySelectorAll("[data-slot=field-footer] *")].find((n) => n.children.length === 0 && n.textContent.trim() === hint);
          const probe = document.createElement("div");
          document.body.append(probe);
          const colorOf = (v) => {
            probe.style.color = `var(${v})`;
            return getComputedStyle(probe).color;
          };
          const subtle = colorOf("--color-fg-neutral-subtle");
          const positive = colorOf("--color-fg-positive");
          probe.remove();
          const root = el.closest("[data-slot=text-input]");
          const nextInput = field.parentElement.querySelector("[data-new-password] input");
          return {
            invalid: el.getAttribute("aria-invalid"),
            described,
            hintColor: hintEl ? getComputedStyle(hintEl).color : null,
            subtle,
            positive,
            border: getComputedStyle(root, "::after").borderTopColor,
            rootInvalid: root.hasAttribute("data-invalid"),
            textColor: getComputedStyle(el).color,
            nextTextColor: nextInput ? getComputedStyle(nextInput).color : null,
          };
        }, HINT);
      const p = [...errors];

      await next.fill("next-pw-12!");
      await confirm.fill("next-pw-1");
      const typing = await read();
      if (typing.described.includes(HINT)) p.push("앞부분만 친 값에 \"일치합니다\" 가 보인다");

      await confirm.fill("next-pw-12!");
      const typed = await read();
      if (!typed.described.includes(HINT)) p.push(`같은 값을 쳤는데 aria-describedby 가 "${HINT}" 를 가리키지 않는다(${JSON.stringify(typed.described)})`);
      // 칸을 떠나도 그대로, 테두리는 기본(포커스가 없으면 투명 2px) · 글자 색 기본
      await confirm.press("Tab");
      await page.waitForTimeout(400);
      const m = await read();
      if (!m.described.includes(HINT)) p.push("칸을 떠난 뒤 \"일치합니다\" 가 사라졌다");
      if (m.invalid === "true" || m.rootInvalid) p.push("일치하는데 확인 칸이 오류다");
      if (m.hintColor !== m.subtle) p.push(`안내 글 색 ${m.hintColor} — 설명 색 fg-neutral-subtle(${m.subtle}) 이어야${m.hintColor === m.positive ? "(초록)" : ""}`);
      if (m.border !== "rgba(0, 0, 0, 0)") p.push(`일치할 때 칸 테두리(::after) ${m.border} — 기본(투명) 이어야`);
      if (m.nextTextColor && m.textColor !== m.nextTextColor) p.push(`확인 칸 글자 색 ${m.textColor} — 새 비밀번호 칸(${m.nextTextColor})과 같아야`);
      const outside = await confirm.evaluate((el, text) => {
        const field = el.closest("[data-slot=field]");
        return [...document.querySelectorAll("p, span, div")].filter((n) => n.children.length === 0 && n.textContent.trim() === text && !field?.contains(n)).length;
      }, HINT);
      if (outside) p.push(`"${HINT}" 가 확인 칸 Field 밖에 ${outside} 번 그려진다`);

      // 새 비밀번호를 바꿔 어긋나면 안내가 걷히고, [저장] 하면 오류가 설명 자리를 대신한다
      await next.fill("next-pw-99!");
      const changed = await read();
      if (changed.described.includes(HINT)) p.push("새 비밀번호를 바꿔 어긋났는데 \"일치합니다\" 가 남았다");
      await page.getByRole("button", { name: "저장", exact: true }).click();
      const bad = await read();
      if (bad.invalid !== "true") p.push(`불일치 [저장] 뒤 확인 칸 aria-invalid=${bad.invalid} — "true" 여야`);
      if (!bad.described.some((x) => x.includes(MISMATCH))) p.push(`불일치 [저장] 뒤 aria-describedby 가 오류 글을 가리키지 않는다(${JSON.stringify(bad.described)})`);
      if (bad.described.includes(HINT)) p.push("오류와 \"일치합니다\" 가 함께 이어진다 — 오류가 설명 자리를 대신해야");

      // 다시 같게 고치면 오류가 걷히고 안내가 돌아온다
      await next.fill("next-pw-12!");
      const fixed = await read();
      if (fixed.invalid === "true") p.push("같게 고쳤는데 오류가 남았다");
      if (!fixed.described.includes(HINT)) p.push("같게 고쳤는데 \"일치합니다\" 가 돌아오지 않는다");
      await ctx.close();
      return p;
    },
  },
  // "일치합니다" 는 상태 알림(WCAG 4.1.3) — 화면 밖 polite 자리에 불일치 → 일치로 바뀌는 순간에만 한 번 넣는다.
  // 글자마다 · 일치한 채 다시 그릴 때 다시 넣지 않고, 어긋났다가 다시 맞으면 또 넣는다(보이는 설명 · describedby 는 위 판정이 본다)
  {
    name: "비밀번호 바꾸기 — \"일치합니다\" 는 화면 밖 polite 자리에 일치로 바뀌는 순간 한 번만 들어가고, 어긋났다 다시 맞으면 또 들어간다",
    async run() {
      const { ctx, page, errors } = await open("password-change", { width: 1440 });
      const HINT = "비밀번호가 일치합니다.";
      const current = page.getByLabel("현재 비밀번호", { exact: true });
      const next = page.getByLabel("새 비밀번호", { exact: true });
      const confirm = page.getByLabel("새 비밀번호 확인", { exact: true });
      await confirm.waitFor();
      const p = [...errors];
      // 확인 칸 Field 안의 polite · 화면 밖 자리(오류용 Field 자리 말고 상태용) — 그 글이 바뀐 기록을 모은다
      const setup = await confirm.evaluate((el) => {
        const field = el.closest("[data-slot=field]");
        const regions = [...field.querySelectorAll("[aria-live=polite]")].filter((n) => !n.closest("[data-slot=field-footer]"));
        window.__status = { writes: [] };
        const watch = (n) => {
          let last = n.textContent;
          new MutationObserver(() => {
            if (n.textContent === last) return;
            last = n.textContent;
            window.__status.writes.push(last);
          }).observe(n, { childList: true, subtree: true, characterData: true });
        };
        regions.forEach(watch);
        return { regions: regions.length };
      });
      // 오류용 자리(Field 가 둔 것)와 상태용 자리 둘 — 상태용은 sr-only
      if (setup.regions < 2) p.push(`확인 칸 Field 안 polite 자리가 ${setup.regions} 개 — 오류용 말고 상태용 sr-only 자리가 없다`);
      const writes = () => page.evaluate(() => window.__status.writes.filter((t) => t.trim() !== ""));
      const all = () => page.evaluate(() => window.__status.writes.slice());

      await current.fill("current-pw1!");
      await next.fill("next-pw-12!");
      await confirm.click();
      await confirm.pressSequentially("next-pw-1", { delay: 10 });
      if ((await writes()).length) p.push(`일치하기 전 글자마다 알림 자리에 글이 들어갔다(${JSON.stringify(await writes())})`);
      await confirm.pressSequentially("2!", { delay: 10 });
      let w = await writes();
      if (w.length !== 1 || w[0].trim() !== HINT) p.push(`일치한 순간 알림 자리에 "${HINT}" 가 한 번 들어가야 — ${JSON.stringify(w)}`);

      // 일치한 채 다시 그려도(다른 칸 입력 · 칸 떠나기 · 같은 값 다시 넣기) 알림 자리는 그대로
      const before = (await all()).length;
      await current.pressSequentially("x", { delay: 10 });
      await confirm.press("Tab");
      await confirm.fill("next-pw-12!");
      await page.waitForTimeout(100);
      if ((await all()).length !== before) p.push(`일치한 채 다시 그렸는데 알림 자리가 바뀌었다(${JSON.stringify((await all()).slice(before))})`);

      // 더 쳐서 어긋나면 비우고(읽을 글 없음), 지워서 다시 맞으면 또 한 번 넣는다
      await confirm.click();
      await confirm.press("End");
      await confirm.pressSequentially("z", { delay: 10 });
      const cleared = await confirm.evaluate((el) => {
        const field = el.closest("[data-slot=field]");
        return [...field.querySelectorAll("[aria-live=polite]")].filter((n) => !n.closest("[data-slot=field-footer]")).map((n) => n.textContent.trim());
      });
      if (cleared.some((t) => t === HINT)) p.push("더 쳐서 어긋났는데 알림 자리에 \"일치합니다\" 가 남았다 — 비워야 다음 일치 때 다시 읽힌다");
      if ((await writes()).length > 1) p.push(`어긋날 때 알림 자리에 새 글이 들어갔다(${JSON.stringify(await writes())})`);
      await confirm.press("Backspace");
      w = await writes();
      if (w.length !== 2 || w[1].trim() !== HINT) p.push(`다시 일치하면 "${HINT}" 가 또 한 번 들어가야 — ${JSON.stringify(w)}`);
      await ctx.close();
      return p;
    },
  },
  {
    name: '화면의 표면 바닥(옆 패널 · 대화상자 · 팝오버 · 시트 · 경고)에 크기를 주지 않은 Button 을 span · div 로 묶지 않는다 — 바닥이 크기를 못 준다',
    async run() {
      const p = [];
      let seen = 0;
      for (const file of codeFiles(resolve(ROOT, "src"))) {
        if (/[\\/]shared[\\/]ds[\\/]|\.demo\./.test(file)) continue;
        const src = readFileSync(file, "utf8");
        for (const f of src.matchAll(/<(SidePanelFooter|DialogFooter|ResponsiveDialogFooter|PopoverFooter|BottomSheetFooter|AlertDialogFooter)(?=[\s>])[\s\S]*?<\/\1>/g)) {
          for (const b of f[0].matchAll(/<Button\b[\s\S]*?>/g)) {
            seen += 1;
            if (/\ssize=/.test(b[0])) continue;
            const before = f[0].slice(0, b.index);
            const opened = (before.match(/<(span|div)\b(?![^>]*\/>)/g) ?? []).length - (before.match(/<\/(span|div)>/g) ?? []).length;
            if (opened > 0) p.push(`${file.slice(ROOT.length + 1)}:${src.slice(0, f.index + b.index).split("\n").length} 바닥 버튼이 span · div 안 — 바닥의 바로 아래 자식으로`);
          }
        }
      }
      if (seen < 20) p.push(`표면 바닥 Button 을 ${seen} 개만 찾았다 — 찾는 식이 깨졌다`);
      return p;
    },
  },
];

// ── 스크롤 칸 가장자리(groo-design #276 · #279 · #280 · #281 — 담다 #680 · #685 · #686 · #687 · #688) ──
// 무대 scene=edge — 넘치는 본문(버튼 줄 14, 첫 · 끝 줄 높이 40)을 시트 · 옆 패널 · 대화상자 · 팝오버에 머리 · 바닥을 바꿔 가며 연다.
// 판정(전 → 후 실측은 PR 본문):
//   ① 가만히 — 머리 글 끝 → 첫 줄 위(머리가 있으면 16 — 머리 12 + 본문 위 안쪽 4, 없으면 본문 위 24) · 끝 줄 아래 → 바닥 내용 위
//      (시트 12 · 그 밖 16) 또는 본문 아래 끝(시트 16 · 그 밖 24). 보이는 거리는 나누기 전과 같다
//   ② Tab 으로 첫 줄 → 끝 줄 → Shift+Tab 으로 다시 첫 줄 — 초점 고리(바깥 = outline 두께 + 띄움)가 스크롤 칸(본문의 보이는 칸) 안
//   ③ 처음 ↔ 끝 넘김(Radix FocusScope loop — preventScroll 로 옮긴다) — 넘어간 칸이 본문 안에 드러난다(담다 #685)
//   ④ 마우스로 반쯤 가린 줄을 눌러도 본문 scrollTop 그대로(키보드로 옮긴 초점만 드러낸다)
const EDGE_SLOT = { sheet: "bottom-sheet", panel: "side-panel", dialog: "dialog", popover: "popover" };
const EDGE_WIDTH = { sheet: 390, panel: 1440, dialog: 1440, popover: 1440 };
const EDGE_GAP = {
  // [머리 글 → 첫 줄, 끝 줄 → 바닥 내용, 끝 줄 → 본문 아래 끝(바닥 없음)]
  sheet: [16, 12, 16],
  panel: [16, 16, 24],
  dialog: [16, 16, 24],
  popover: [16, 16, 24],
};

async function edgeState(page, slot) {
  return page.evaluate((slot) => {
    const body = document.querySelector(`[data-slot=${slot}-body]`);
    const content = body.parentElement;
    const r = body.getBoundingClientRect();
    const view = { top: r.top + body.clientTop, bottom: r.top + body.clientTop + body.clientHeight };
    const ring = (el) => {
      const b = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const out = cs.outlineStyle === "none" ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
      return { top: b.top - out, bottom: b.bottom + out, out };
    };
    const rows = [...body.querySelectorAll("[data-row]")];
    const heads = [...content.querySelectorAll(`[data-slot=${slot}-title], [data-slot=${slot}-description]`)].filter(
      (el) => !el.classList.contains("sr-only"),
    );
    const footBtn = content.querySelector("[data-check=foot]");
    const active = document.activeElement;
    return {
      scrollTop: body.scrollTop,
      maxScroll: body.scrollHeight - body.clientHeight,
      view,
      headBottom: heads.length ? Math.max(...heads.map((h) => h.getBoundingClientRect().bottom)) : null,
      first: rows[0].getBoundingClientRect().top,
      last: rows.at(-1).getBoundingClientRect().bottom,
      bodyContentTop: r.top + parseFloat(getComputedStyle(body).paddingTop),
      bodyBottom: r.bottom,
      bodyPadTop: parseFloat(getComputedStyle(body).paddingTop),
      bodyPadBottom: parseFloat(getComputedStyle(body).paddingBottom),
      footTop: footBtn ? footBtn.getBoundingClientRect().top : null,
      active: active?.dataset?.row ?? active?.dataset?.slot ?? active?.dataset?.check ?? active?.tagName,
      activeInBody: body.contains(active) && active !== body,
      activeRing: body.contains(active) && active !== body ? ring(active) : null,
    };
  }, slot);
}

const edgeLog = [];
function edgeCase(surface, head, foot) {
  const slot = EDGE_SLOT[surface];
  const label = `${surface}${head ? " 머리" : " 머리 없음"}${foot ? " · 바닥" : " · 바닥 없음"}`;
  return {
    name: `스크롤 칸 가장자리 — ${label}: 첫 · 끝 줄 Tab 고리가 칸 안, 처음 ↔ 끝 넘김 드러남, 마우스 누름 그대로, 가만히 거리 그대로`,
    async run() {
      const p = [];
      const log = { label };
      const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width: EDGE_WIDTH[surface], height: LAYOUT } });
      try {
        const page = await ctx.newPage();
        await page.goto(`${base}${HARNESS}?scene=edge&surface=${surface}&head=${head ? 1 : 0}&foot=${foot ? 1 : 0}`);
        await page.locator(`[data-slot=${slot}-body] [data-row="0"]`).waitFor();
        await page.waitForTimeout(450);
        const [gHead, gFoot, gEnd] = EDGE_GAP[surface];
        let s = await edgeState(page, slot);
        if (!(s.maxScroll > 40)) p.push(`본문이 넘치지 않는다(maxScroll ${s.maxScroll})`);
        // ① 가만히 — 위
        const top = s.headBottom != null ? s.first - s.headBottom : s.first - s.view.top;
        log.top = top;
        log.padTop = s.bodyPadTop;
        const wantTop = s.headBottom != null ? gHead : 24;
        if (Math.abs(top - wantTop) > 0.6) p.push(`${s.headBottom != null ? "머리 글 → 첫 줄" : "본문 위 → 첫 줄"} ${top.toFixed(1)} (스펙 ${wantTop})`);
        // ① 가만히 — 아래(끝까지 민 뒤)
        await page.evaluate((slot) => {
          const b = document.querySelector(`[data-slot=${slot}-body]`);
          b.scrollTop = b.scrollHeight;
        }, slot);
        await page.waitForTimeout(50);
        s = await edgeState(page, slot);
        const bottom = foot ? s.footTop - s.last : s.bodyBottom - s.last;
        log.bottom = bottom;
        log.padBottom = s.bodyPadBottom;
        const wantBottom = foot ? gFoot : gEnd;
        if (Math.abs(bottom - wantBottom) > 0.6) p.push(`끝 줄 → ${foot ? "바닥 내용" : "본문 아래 끝"} ${bottom.toFixed(1)} (스펙 ${wantBottom})`);
        await page.evaluate((slot) => {
          document.querySelector(`[data-slot=${slot}-body]`).scrollTop = 0;
        }, slot);
        // ① 가만히 — 넘치지 않는 짧은 본문(줄 셋)에서도 같은 거리(끝까지 민 넘치는 본문은 줄의 누르는 영역 44 가 스크롤 넘침에 들어
        // 나누기 전에는 2 더 떠 보였다 — 짧은 본문이 화면 그대로의 거리다)
        {
          const short = await ctx.newPage();
          await short.goto(`${base}${HARNESS}?scene=edge&surface=${surface}&head=${head ? 1 : 0}&foot=${foot ? 1 : 0}&rows=3`);
          await short.locator(`[data-slot=${slot}-body] [data-row="0"]`).waitFor();
          await short.waitForTimeout(450);
          const ss = await edgeState(short, slot);
          const sTop = ss.headBottom != null ? ss.first - ss.headBottom : ss.first - ss.view.top;
          // 옆 패널은 본문이 화면 높이를 채워 끝 줄 아래가 비어 있다 — 본문 내용 아래 끝(안쪽 여백 위)에서 잰다
          const sBottom =
            surface === "panel"
              ? (foot ? ss.footTop - ss.bodyBottom : 0) + ss.bodyPadBottom
              : foot
                ? ss.footTop - ss.last
                : ss.bodyBottom - ss.last;
          log.shortTop = sTop;
          log.shortBottom = sBottom;
          if (ss.maxScroll > 0) p.push(`짧은 본문이 넘친다(maxScroll ${ss.maxScroll})`);
          if (Math.abs(sTop - wantTop) > 0.6) p.push(`짧은 본문 위 거리 ${sTop.toFixed(1)} (스펙 ${wantTop})`);
          if (Math.abs(sBottom - wantBottom) > 0.6) p.push(`짧은 본문 아래 거리 ${sBottom.toFixed(1)} (스펙 ${wantBottom})`);
          await short.close();
        }
        // ② Tab 으로 첫 줄까지 → 끝 줄까지 → Shift+Tab 으로 첫 줄까지
        // 지나는 줄마다 고리가 칸 밖으로 나간 만큼(가장 큰 값)도 모은다 — 중간 줄이 칸 위 · 아래 끝에 멈출 때 스크롤 여유 4 가 맡는다
        const ringFit = (st) => ({ top: st.activeRing.top - st.view.top, bottom: st.activeRing.bottom - st.view.bottom });
        const passCut = { down: 0, up: 0 };
        const tabTo = async (key, want, max) => {
          for (let i = 0; i < max; i += 1) {
            await page.keyboard.press(key);
            await page.waitForTimeout(40);
            const st = await edgeState(page, slot);
            if (st.activeRing) {
              const f = ringFit(st);
              const dir = key === "Tab" ? "down" : "up";
              passCut[dir] = Math.max(passCut[dir], -f.top, f.bottom);
            }
            if (st.active === String(want)) return st;
          }
          return null;
        };
        const firstDown = await tabTo("Tab", 0, 8);
        if (!firstDown) p.push("Tab 으로 첫 줄에 닿지 못했다");
        else {
          const f = ringFit(firstDown);
          log.firstRing = -f.top;
          if (firstDown.activeRing.out < 1) p.push("첫 줄 초점 고리가 보이지 않는다(focus-visible 아님)");
          if (f.top < -0.5) p.push(`첫 줄 고리가 칸 위 끝을 ${(-f.top).toFixed(1)} 넘는다`);
        }
        const lastDown = await tabTo("Tab", 13, 16);
        if (!lastDown) p.push("Tab 으로 끝 줄에 닿지 못했다");
        else {
          const f = ringFit(lastDown);
          log.lastRing = f.bottom;
          if (f.bottom > 0.5) p.push(`끝 줄 고리가 칸 아래 끝을 ${f.bottom.toFixed(1)} 넘는다`);
        }
        const firstUp = await tabTo("Shift+Tab", 0, 16);
        if (!firstUp) p.push("Shift+Tab 으로 첫 줄에 닿지 못했다");
        else {
          const f = ringFit(firstUp);
          log.firstUpRing = -f.top;
          if (f.top < -0.5) p.push(`위로 올라온 첫 줄 고리가 칸 위 끝을 ${(-f.top).toFixed(1)} 넘는다`);
        }
        log.passDown = passCut.down;
        log.passUp = passCut.up;
        if (passCut.down > 0.5) p.push(`Tab 으로 내려가는 줄 고리가 칸 끝을 ${passCut.down.toFixed(1)} 넘는다`);
        if (passCut.up > 0.5) p.push(`Shift+Tab 으로 올라가는 줄 고리가 칸 끝을 ${passCut.up.toFixed(1)} 넘는다`);
        // ③ 처음 → 끝 넘김: 본문 맨 위에서 표면의 첫 칸에 초점을 두고 Shift+Tab — 표면의 끝 칸(바닥이 없으면 본문 끝 줄)으로 넘어간다
        const edgeFocus = (which) =>
          page.evaluate(
            ({ slot, which }) => {
              const body = document.querySelector(`[data-slot=${slot}-body]`);
              const content = body.closest("[role=dialog]") ?? body.parentElement;
              const all = [...content.querySelectorAll("button, [tabindex]:not([tabindex='-1'])")].filter(
                (el) => !el.disabled && el.getClientRects().length > 0 && el.tabIndex >= 0,
              );
              if (which === "first") body.scrollTop = 0;
              else body.scrollTop = body.scrollHeight;
              const el = which === "first" ? all[0] : all.at(-1);
              el.focus({ preventScroll: true });
              return el.dataset.row ?? el.dataset.slot ?? el.dataset.check ?? el.tagName;
            },
            { slot, which },
          );
        const reveal = async (from, key) => {
          const at = await edgeFocus(from);
          await page.keyboard.press(key);
          await page.waitForTimeout(120);
          const st = await edgeState(page, slot);
          const r = st.activeRing ? ringFit(st) : null;
          return { at, to: st.active, cut: r ? Math.max(0, -r.top, r.bottom) : 0, inBody: st.activeInBody };
        };
        // 팝오버는 초점을 가두지 않아(모달이 아니다 — popover.md) 넘김이 없다. 처음에서 Shift+Tab 은 트리거로 나간다
        if (surface !== "popover") {
          const wrapBack = await reveal("first", "Shift+Tab");
          log.wrapBack = wrapBack;
          if (wrapBack.cut > 0.5) p.push(`처음 → 끝 넘김(${wrapBack.at} → ${wrapBack.to}) 칸이 ${wrapBack.cut.toFixed(1)} 가려진 채 초점`);
          if (!foot && wrapBack.to !== "13") p.push(`처음 → 끝 넘김이 끝 줄로 가지 않았다(${wrapBack.to})`);
          const wrapFwd = await reveal("last", "Tab");
          log.wrapFwd = wrapFwd;
          if (wrapFwd.cut > 0.5) p.push(`끝 → 처음 넘김(${wrapFwd.at} → ${wrapFwd.to}) 칸이 ${wrapFwd.cut.toFixed(1)} 가려진 채 초점`);
        }
        // ④ 마우스 — 아래 끝에 반쯤 걸친 줄을 눌러도 본문은 그대로
        const target = await page.evaluate((slot) => {
          // 맨 위에서 아래 끝을 넘는 첫 줄이 본문 아래 끝에 반쯤 걸치게 민다
          const body = document.querySelector(`[data-slot=${slot}-body]`);
          body.scrollTop = 0;
          const viewTop = body.getBoundingClientRect().top + body.clientTop;
          const row = [...body.querySelectorAll("[data-row]")].find((el) => el.getBoundingClientRect().bottom > viewTop + body.clientHeight);
          if (!row) return null;
          const rel = row.getBoundingClientRect().top - viewTop;
          body.scrollTop = Math.max(0, rel + row.offsetHeight / 2 - body.clientHeight);
          const bottom = viewTop + body.clientHeight;
          const r = row.getBoundingClientRect();
          if (!(r.top < bottom - 6 && r.bottom > bottom)) return null;
          return { x: r.left + 10, y: (r.top + bottom) / 2, before: body.scrollTop };
        }, slot);
        if (!target) p.push("아래 끝에 걸친 줄이 없다 — 무대가 바뀌었다");
        else {
          await page.mouse.click(target.x, target.y);
          await page.waitForTimeout(120);
          const after = await page.evaluate((slot) => document.querySelector(`[data-slot=${slot}-body]`).scrollTop, slot);
          log.mouse = after - target.before;
          if (Math.abs(after - target.before) > 0.5) p.push(`마우스로 누른 줄에 본문이 ${after - target.before} 움직였다`);
        }
      } finally {
        await ctx.close();
      }
      edgeLog.push(log);
      if (process.env.EDGE_LOG) console.log(`  · ${JSON.stringify(log)}`);
      return p;
    },
  };
}
for (const [surface, head, foot] of [
  ["sheet", true, true],
  ["sheet", true, false],
  ["panel", true, true],
  ["panel", true, false],
  ["dialog", true, true],
  ["dialog", true, false],
  ["dialog", false, true],
  ["dialog", false, false],
  ["popover", true, true],
  ["popover", true, false],
  ["popover", false, true],
  ["popover", false, false],
])
  cases.push(edgeCase(surface, head, foot));

// ── 키보드 초점 드러내기 — Field 한 벌(2026-12-03 QA · DESIGN.md Layout › Safe Area "화면 키보드" "초점 칸 전체가 … 보입니다 ·
// 칸이 반쯤이라도 가리지 않습니다") ──
// 무대 scene=field — 실제 부서 수정 대화상자(DepartmentFormDialog)를 1280(Dialog) · 390(Bottom Sheet)에서 연다. 본문이 조금 넘치는 높이
// (1280 × 866 — 끝까지 52, QA 의 대화상자와 같은 넘침)에서 브라우저는 입력만 보이게 멈춰 "한글 이름" 라벨이 위로 숨었다(52 → 30).
// 판정(전 → 후 실측은 PR 본문):
//   ① 끝 칸(설명)에서 Tab 으로 바닥 · 넘김을 지나 첫 칸(한글 이름)까지 — 첫 Field 라벨 윗변 ≥ 칸 위 + scroll-padding
//   ② 보통 Shift+Tab 으로 위 Field — 입력은 보이고 라벨만 숨은 자리에서 올라가면 라벨까지 보인다
//   ③ Field 가 보이는 칸보다 크면(설명 40줄 Textarea) 입력 요소 기준 — 입력 윗변을 칸 위에(Field 윗변이 아니라)
//   ④ Field 한 벌이 이미 보이면 scrollTop 그대로
//   ⑤ 마우스로 라벨이 숨은 Field 의 입력을 눌러도 scrollTop 그대로
const FIELD_VIEW = { dialog: [1280, 866], sheet: [390, 760] };
async function fieldState(page) {
  return page.evaluate(() => {
    const body = document.querySelector("[data-slot=dialog-body], [data-slot=bottom-sheet-body]");
    const r = body.getBoundingClientRect();
    const cs = getComputedStyle(body);
    const viewTop = r.top + body.clientTop + (parseFloat(cs.scrollPaddingTop) || 0);
    const viewBottom = r.top + body.clientTop + body.clientHeight - (parseFloat(cs.scrollPaddingBottom) || 0);
    const fields = [...body.querySelectorAll("[data-slot=field]")].map((f) => {
      const b = f.getBoundingClientRect();
      const control = f.querySelector("input, textarea");
      return { top: b.top, bottom: b.bottom, controlTop: control?.getBoundingClientRect().top ?? null };
    });
    const a = document.activeElement;
    const own = a?.closest?.("[data-slot=field]");
    return {
      slot: body.dataset.slot,
      scrollTop: body.scrollTop,
      maxScroll: body.scrollHeight - body.clientHeight,
      viewTop,
      viewBottom,
      fields,
      activeField: own ? [...body.querySelectorAll("[data-slot=field]")].indexOf(own) : -1,
      activeTag: a?.tagName,
      activeTop: a?.getBoundingClientRect().top ?? null,
    };
  });
}
function fieldCase(surface) {
  const [width, height] = FIELD_VIEW[surface];
  return {
    name: `키보드 초점 드러내기 — 부서 수정 ${surface} ${width}×${height}: 끝 → Tab 첫 칸 라벨까지, Shift+Tab 위 칸 라벨까지, 긴 Textarea 는 입력 기준, 보이면 그대로, 마우스 그대로`,
    async run() {
      const p = [];
      const log = { surface };
      const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width, height } });
      try {
        const open = async (extra = "") => {
          const page = await ctx.newPage();
          await page.goto(`${base}${HARNESS}?scene=field${extra}`);
          await page.locator("[data-slot=field]").first().waitFor();
          await page.waitForTimeout(450);
          return page;
        };
        // 키보드로 칸에 들어간 것처럼 — 키를 한 번 눌러 둔 뒤 preventScroll 초점(브라우저 스크롤 없이 지금 자리 그대로)
        const kbFocus = async (page, pick) => {
          await page.keyboard.press("Shift");
          await page.evaluate((pick) => {
            const body = document.querySelector("[data-slot=dialog-body], [data-slot=bottom-sheet-body]");
            const el = pick === "desc" ? body.querySelector("textarea") : body.querySelectorAll("[data-slot=field]")[pick].querySelector("input, textarea");
            el.focus({ preventScroll: true });
          }, pick);
          await page.waitForTimeout(120);
        };
        const setScroll = (page, v) =>
          page.evaluate((v) => {
            document.querySelector("[data-slot=dialog-body], [data-slot=bottom-sheet-body]").scrollTop = v;
          }, v);
        // 0번 Field 입력은 보이고 라벨만 숨은 자리 — 입력 윗변을 칸 위 + 2 에
        const hideLabel = async (page, idx) => {
          const s = await fieldState(page);
          await setScroll(page, s.scrollTop + (s.fields[idx].controlTop - (s.viewTop + 2)));
          await page.waitForTimeout(60);
          return fieldState(page);
        };

        // ① 끝 칸 → Tab … → 첫 칸
        {
          const page = await open();
          let s = await fieldState(page);
          if (!(s.maxScroll > 20)) p.push(`본문이 넘치지 않는다(maxScroll ${s.maxScroll})`);
          await setScroll(page, s.maxScroll);
          await kbFocus(page, "desc");
          const before = (await fieldState(page)).scrollTop;
          let presses = 0;
          for (; presses < 8; presses += 1) {
            await page.keyboard.press("Tab");
            await page.waitForTimeout(120);
            s = await fieldState(page);
            if (s.activeField === 0 && s.activeTag === "INPUT") break;
          }
          log.wrap = { before, after: s.scrollTop, labelTop: +(s.fields[0].top - s.viewTop).toFixed(1), presses: presses + 1 };
          if (s.activeField !== 0) p.push("Tab 으로 첫 칸(한글 이름)에 닿지 못했다");
          else if (s.fields[0].top < s.viewTop - 0.5)
            p.push(`끝 → 첫 칸: 라벨 윗변이 칸 위(+scroll-padding)보다 ${(s.viewTop - s.fields[0].top).toFixed(1)} 위에 숨었다(scrollTop ${before} → ${s.scrollTop})`);
          await page.close();
        }
        // ② Shift+Tab 으로 위 Field
        {
          const page = await open();
          await kbFocus(page, 1);
          const before = await hideLabel(page, 0);
          if (!(before.fields[0].top < before.viewTop)) p.push("Shift+Tab 무대: 위 Field 라벨이 숨지 않았다");
          await page.keyboard.press("Shift+Tab");
          await page.waitForTimeout(150);
          const s = await fieldState(page);
          log.shiftTab = { before: before.scrollTop, after: s.scrollTop, labelTop: +(s.fields[0].top - s.viewTop).toFixed(1) };
          if (s.activeField !== 0) p.push(`Shift+Tab 이 위 칸으로 가지 않았다(${s.activeField})`);
          else if (s.fields[0].top < s.viewTop - 0.5)
            p.push(`Shift+Tab 위 칸: 라벨 윗변이 칸 위보다 ${(s.viewTop - s.fields[0].top).toFixed(1)} 위에 숨었다(scrollTop ${before.scrollTop} → ${s.scrollTop})`);
          await page.close();
        }
        // ③ 긴 Textarea(설명 40줄) — 바로 앞 칸에서 Tab
        {
          const page = await open("&desc=long");
          await page.keyboard.press("Shift");
          await page.evaluate(() => {
            const body = document.querySelector("[data-slot=dialog-body], [data-slot=bottom-sheet-body]");
            const content = body.closest("[role=dialog]") ?? body.parentElement;
            const all = [...content.querySelectorAll("button, input, textarea, [tabindex]:not([tabindex='-1'])")].filter(
              (el) => !el.disabled && el.getClientRects().length > 0 && el.tabIndex >= 0,
            );
            const i = all.indexOf(body.querySelector("textarea"));
            body.scrollTop = 0;
            all[i - 1].focus({ preventScroll: true });
          });
          await page.waitForTimeout(150);
          await page.keyboard.press("Tab");
          await page.waitForTimeout(150);
          const s = await fieldState(page);
          const last = s.fields.at(-1);
          log.longTextarea = { after: s.scrollTop, fieldH: Math.round(last.bottom - last.top), view: Math.round(s.viewBottom - s.viewTop), inputTop: +(s.activeTop - s.viewTop).toFixed(1) };
          if (s.activeTag !== "TEXTAREA") p.push(`긴 Textarea 에 닿지 못했다(${s.activeTag})`);
          else {
            if (!(last.bottom - last.top > s.viewBottom - s.viewTop)) p.push("긴 Textarea Field 가 보이는 칸보다 작다 — 무대가 바뀌었다");
            if (Math.abs(s.activeTop - s.viewTop) > 1) p.push(`긴 Textarea: 입력 윗변이 칸 위에 오지 않았다(${(s.activeTop - s.viewTop).toFixed(1)})`);
          }
          await page.close();
        }
        // ④ 이미 보이면 그대로 — 첫 칸에서 Tab 으로 둘째 칸(둘 다 보이는 자리)
        {
          const page = await open();
          await setScroll(page, 0);
          await kbFocus(page, 0);
          const before = await fieldState(page);
          const f = before.fields[1];
          if (!(f.top >= before.viewTop && f.bottom <= before.viewBottom)) p.push("보임 무대: 둘째 Field 가 다 보이지 않는다");
          await page.keyboard.press("Tab");
          await page.waitForTimeout(150);
          const s = await fieldState(page);
          log.visible = { before: before.scrollTop, after: s.scrollTop };
          if (s.activeField !== 1) p.push(`Tab 이 둘째 칸으로 가지 않았다(${s.activeField})`);
          if (s.scrollTop !== before.scrollTop) p.push(`이미 보이는 Field 로 옮겼는데 본문이 ${s.scrollTop - before.scrollTop} 움직였다`);
          await page.close();
        }
        // ⑤ 마우스 — 라벨이 숨은 Field 의 입력을 눌러도 그대로
        {
          const page = await open();
          await page.mouse.click(5, 5);
          const before = await hideLabel(page, 0);
          const box = await page.locator("[data-slot=field] input").first().boundingBox();
          await page.mouse.click(box.x + 20, box.y + box.height / 2);
          await page.waitForTimeout(150);
          const s = await fieldState(page);
          log.mouse = { before: before.scrollTop, after: s.scrollTop };
          if (s.activeField !== 0) p.push("마우스로 누른 칸에 초점이 가지 않았다");
          if (Math.abs(s.scrollTop - before.scrollTop) > 0.5) p.push(`마우스로 누른 칸에 본문이 ${s.scrollTop - before.scrollTop} 움직였다`);
          await page.close();
        }
      } finally {
        await ctx.close();
      }
      if (process.env.EDGE_LOG) console.log(`  · ${JSON.stringify(log)}`);
      return p;
    },
  };
}
for (const surface of ["dialog", "sheet"]) cases.push(fieldCase(surface));

// ── 키보드가 닫힌 뒤에도 Field 한 벌(groo-design #282 DESIGN.md 「화면 키보드」 "초점이 남은 채 키보드가 닫힌 뒤에도 다시 맞춘다") ──
// 무대 scene=field 를 390 × 760 Bottom Sheet 로, 보이는 영역을 가짜로 끼워 연다. 첫 Field 라벨이 머리 밑에 숨은 자리에서 입력을 눌러
// 들어가면(손가락 — 키보드 초점 드러내기는 안 건다) 키보드가 떠 Field 한 벌이 보이게 본문을 내린다. 초점이 남은 채 키보드만 내려가면
// (안드로이드 뒤로) 넣은 스크롤을 되돌리는데, 되돌린 자리가 처음의 라벨 숨은 자리다 — 거기서 한 번 더 맞춰 라벨까지 보여야 한다.
// 고치기 전에는 되돌린 자리에 멈춰 라벨이 다시 숨었다.
cases.push({
  name: "키보드가 닫힌 뒤 — 부서 수정 sheet 390×760: 라벨이 숨은 칸을 눌러 들어간 뒤 초점이 남은 채 키보드만 내려가도 라벨까지 보인다",
  async run() {
    const p = [];
    const [width, height] = FIELD_VIEW.sheet;
    const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width, height } });
    await ctx.addInitScript(fakeVisualViewport, height);
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}${HARNESS}?scene=field`);
      await page.locator("[data-slot=field]").first().waitFor();
      await page.waitForTimeout(450);
      // 첫 Field 입력은 보이고 라벨만 숨은 자리 — 입력 윗변을 칸 위 + 2 에
      let s = await fieldState(page);
      await page.evaluate((v) => {
        document.querySelector("[data-slot=bottom-sheet-body]").scrollTop = v;
      }, s.scrollTop + (s.fields[0].controlTop - (s.viewTop + 2)));
      await page.waitForTimeout(60);
      const hidden = await fieldState(page);
      if (!(hidden.fields[0].top < hidden.viewTop)) p.push("무대: 첫 Field 라벨이 숨지 않았다");
      const box = await page.locator("[data-slot=field] input").first().boundingBox();
      await page.mouse.click(box.x + 20, box.y + box.height / 2);
      await page.waitForTimeout(150);
      await page.evaluate(() => window.__vv(400));
      await page.waitForTimeout(150);
      const up = await fieldState(page);
      if (up.fields[0].top < up.viewTop - 0.5) p.push(`키보드가 뜬 뒤 라벨이 ${(up.viewTop - up.fields[0].top).toFixed(1)} 숨었다`);
      await page.evaluate((h) => window.__vv(h), height);
      await page.waitForTimeout(150);
      s = await fieldState(page);
      if (s.activeField !== 0) p.push(`키보드를 내린 뒤 초점이 첫 칸에 남지 않았다(${s.activeField})`);
      else if (s.fields[0].top < s.viewTop - 0.5)
        p.push(`키보드를 내린 뒤 라벨 윗변이 칸 위보다 ${(s.viewTop - s.fields[0].top).toFixed(1)} 위에 숨었다(scrollTop ${hidden.scrollTop} → ${up.scrollTop} → ${s.scrollTop})`);
      if (process.env.EDGE_LOG)
        console.log(`  · ${JSON.stringify({ hidden: hidden.scrollTop, up: up.scrollTop, down: s.scrollTop, labelTop: +(s.fields[0].top - s.viewTop).toFixed(1) })}`);
      await page.close();
    } finally {
      await ctx.close();
    }
    return p;
  },
});

const only = process.argv[2];
const picked = only ? cases.filter((c) => c.name.includes(only)) : cases;

let failed = 0;
try {
  for (const c of picked) {
    let problems;
    try {
      problems = await c.run();
    } catch (e) {
      problems = [String(e?.message ?? e).split("\n")[0]];
    }
    console.log(`${problems.length ? "✗" : "✓"} ${c.name}${problems.length ? ` — ${problems.join(", ")}` : ""}`);
    if (problems.length) failed += 1;
  }
} finally {
  await browser.close();
  await server.close();
}

if (failed) {
  console.error(`\n${failed}건 실패`);
  process.exit(1);
}
console.log(`\n${picked.length}건 통과`);
