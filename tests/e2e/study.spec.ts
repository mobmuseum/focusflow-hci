import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { defaultSettings } from "../../lib/settings";
import { quizLibraryImportSchema } from "../../lib/study-quiz";
const headers = { origin: "http://127.0.0.1:3100" };
const text =
  "Working memory holds information briefly. Attention helps students follow a reading. A quiet environment can make reading comfortable. The text describes learning and effort, without promising a treatment or cure.";
async function register(page: Page, name: string) {
  const email = `study-${randomUUID()}@example.test`;
  await page.goto("/login");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Password", { exact: false })
    .fill("a calm research passphrase");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}
async function researcher(page: Page) {
  const email = await register(page, "Course researcher");
  if (!process.env.PLAYWRIGHT_TEST_DB)
    throw new Error("An isolated Playwright test database is required.");
  execFileSync(process.execPath, ["scripts/researcher.mjs", "grant", email], {
    env: {
      ...process.env,
      DATABASE_URL: "",
      VERCEL: "",
      FOCUSFLOW_DB_PATH: process.env.PLAYWRIGHT_TEST_DB,
    },
    stdio: "pipe",
  });
  await page.goto("/study/researcher");
  await expect(
    page.getByRole("heading", { name: "Researcher workspace", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Researcher contact", exact: true })
    .fill("Course research team: researcher@example.test");
  await page
    .getByRole("checkbox", { name: "Open enrollment", exact: true })
    .check();
  await page.getByRole("checkbox", { name: /I reviewed this wording/ }).check();
  await page
    .getByRole("button", { name: "Save study information", exact: true })
    .click();
  await expect(page.getByText(/Study information saved/)).toBeVisible();
}
async function consent(page: Page) {
  await page.goto("/study");
  await page
    .getByRole("checkbox", { name: "I am 18 or older.", exact: true })
    .check();
  await page
    .getByRole("checkbox", {
      name: /I understand that requesting a study quiz/,
    })
    .check();
  await page
    .getByRole("checkbox", { name: /I have read this information/ })
    .check();
  await page
    .getByRole("button", { name: "Agree and join study", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Your study participation",
      exact: true,
    }),
  ).toBeVisible();
  return (await (await page.request.get("/api/study")).json())
    .participantId as string;
}
async function accessible(page: Page) {
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
}

test("study: researcher uploads a PDF, directly approves its quiz and participants use the prepared reading", async ({
  browser,
  page,
}) => {
  test.setTimeout(180000);
  const material = quizLibraryImportSchema.parse(
    JSON.parse(
      readFileSync("research-materials/rainwater/quiz-library.json", "utf8"),
    ),
  );
  let generated = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/generate")) generated++;
  });
  await researcher(page);
  let savedId = "";
  try {
    await page.getByText("Upload a reading", { exact: true }).click();
    await page
      .getByLabel("Reading file", { exact: true })
      .setInputFiles("research-materials/rainwater/reading.pdf");
    await expect(
      page.getByRole("textbox", { name: "Study reading text", exact: true }),
    ).toHaveValue(/Rain behaves differently/, { timeout: 30000 });
    await page
      .getByLabel("Study reading title", { exact: true })
      .fill("Rainwater prepared reading");
    await page
      .getByRole("checkbox", {
        name: /I have permission to share this reading/,
      })
      .check();
    await page
      .getByRole("button", { name: "Save shared reading", exact: true })
      .click();
    const review = page.getByRole("region", {
      name: "Review shared reading and quiz",
      exact: true,
    });
    await expect(review).toBeVisible();
    const library = (
      await (
        await page.request.get("/api/study/researcher/quiz-library")
      ).json()
    ).quizzes as { id: string; title: string }[];
    savedId = library.find(
      (item) => item.title === "Rainwater prepared reading",
    )!.id;
    await review
      .getByLabel("Import questions JSON", { exact: true })
      .setInputFiles("research-materials/rainwater/quiz-library.json");
    await expect(
      review.getByRole("textbox", { name: "Question 1 wording", exact: true }),
    ).toHaveValue(material.content.questions[0]!.prompt);
    await review
      .getByRole("button", { name: "Save quiz draft", exact: true })
      .click();
    await expect(
      review.getByText("Draft saved.", { exact: true }),
    ).toBeVisible();
    for (const theme of ["light", "dark", "contrast"] as const) {
      expect(
        (
          await page.request.patch("/api/settings", {
            headers,
            data: { ...defaultSettings, theme },
          })
        ).ok(),
      ).toBe(true);
      await page.reload();
      await page
        .getByRole("button", {
          name: "Review saved reading and quiz Rainwater prepared reading",
          exact: true,
        })
        .click();
      await expect(
        review.getByRole("textbox", {
          name: "Question 1 wording",
          exact: true,
        }),
      ).toHaveValue(material.content.questions[0]!.prompt);
      await accessible(page);
    }
    await review
      .getByRole("checkbox", { name: /I checked every question/ })
      .check();
    await review
      .getByRole("button", { name: "Approve reviewed quiz", exact: true })
      .click();
    await expect(
      review.getByText(/Reading and quiz approved. Participants can select/),
    ).toBeVisible();
    await expect(
      review.getByRole("button", {
        name: "Approve reviewed quiz",
        exact: true,
      }),
    ).toBeDisabled();
    for (const condition of ["baseline", "focusflow"] as const) {
      const participantContext = await browser.newContext();
      try {
        const participant = await participantContext.newPage();
        await register(participant, `Prepared ${condition}`);
        const participantId = await consent(participant);
        expect(
          (
            await page.request.post("/api/study/assign", {
              headers,
              data: { participantId, condition },
            })
          ).ok(),
        ).toBe(true);
        await participant.reload();
        await participant
          .getByRole("combobox", {
            name: "Prepared study reading",
            exact: true,
          })
          .selectOption(savedId);
        await participant
          .getByRole("button", { name: "Use prepared reading", exact: true })
          .click();
        await expect(
          participant.getByText(
            /Prepared reading selected. Its quiz is already approved/,
          ),
        ).toBeVisible();
        await expect(
          participant.getByRole("button", {
            name: "Share excerpt and request quiz",
            exact: true,
          }),
        ).toHaveCount(0);
        await participant
          .getByRole("button", { name: "Start study session", exact: true })
          .click();
        await expect(
          participant.getByRole("button", {
            name: "Finish session and assess",
            exact: true,
          }),
        ).toBeVisible();
        const sessionId = (
          await (await participant.request.get("/api/study")).json()
        ).session.id as string;
        await participant
          .getByRole("link", { name: "Open study reading", exact: true })
          .click();
        await expect(
          participant.getByText(/Rain behaves differently/).first(),
        ).toBeVisible();
        const bionic = participant.getByRole("switch", {
          name: "Bionic text",
          exact: true,
        });
        if (condition === "baseline") await expect(bionic).toHaveCount(0);
        else await expect(bionic).toBeVisible();
        await participant
          .getByRole("link", { name: "Finish study session", exact: true })
          .click();
        await participant
          .getByRole("button", {
            name: "Finish session and assess",
            exact: true,
          })
          .click();
        for (const label of [
          "Mental demand",
          "Physical demand",
          "Time pressure",
          "Performance",
          "Effort",
          "Frustration",
        ])
          await participant
            .getByRole("combobox", { name: label, exact: true })
            .selectOption("20");
        await participant
          .getByRole("button", { name: "Submit workload ratings", exact: true })
          .click();
        for (const question of material.content.questions)
          await participant
            .getByRole("radio", {
              name: question.options[question.answer]!,
              exact: true,
            })
            .check();
        await participant
          .getByRole("button", { name: "Submit quiz answers", exact: true })
          .click();
        await expect(
          participant.getByText(
            "Your study session and assessment have been saved.",
            { exact: true },
          ),
        ).toBeVisible();
        const csv = await (
          await page.request.get("/api/study/export?kind=responses")
        ).text();
        expect(csv).toContain(`"${sessionId}","${condition}"`);
        expect(csv).toContain(`"1","3","0","2","1","5","0","${savedId}"`);
        await accessible(participant);
      } finally {
        await participantContext.close();
      }
    }
    expect(generated).toBe(0);
  } finally {
    if (savedId)
      await page.request.delete("/api/study/researcher/quiz-library", {
        headers,
        data: { id: savedId },
      });
  }
});

test("study: researchers import, save and reuse the same rainwater quiz in both conditions", async ({
  browser,
  page,
}) => {
  test.setTimeout(150000);
  const material = quizLibraryImportSchema.parse(
    JSON.parse(
      readFileSync("research-materials/rainwater/quiz-library.json", "utf8"),
    ),
  );
  let generated = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/generate")) generated++;
  });
  await researcher(page);
  await page.getByText("Import a quiz", { exact: true }).click();
  await page
    .getByLabel("Quiz JSON file", { exact: true })
    .setInputFiles("research-materials/rainwater/quiz-library.json");
  await page
    .getByText(`Preview imported quiz: ${material.title}`, { exact: true })
    .click();
  await expect(
    page.getByText(material.content.questions[0]!.prompt, { exact: true }),
  ).toBeVisible();
  for (const theme of ["light", "dark", "contrast"] as const) {
    await page.request.patch("/api/settings", {
      headers,
      data: { ...defaultSettings, theme },
    });
    await page.reload();
    await page.getByText("Import a quiz", { exact: true }).click();
    await page
      .getByLabel("Quiz JSON file", { exact: true })
      .setInputFiles("research-materials/rainwater/quiz-library.json");
    await page
      .getByText(`Preview imported quiz: ${material.title}`, { exact: true })
      .click();
    await accessible(page);
  }
  await page
    .getByRole("checkbox", { name: /I have permission to reuse/ })
    .check();
  await page
    .getByRole("button", { name: "Import into quiz library", exact: true })
    .click();
  await expect(
    page.getByText(/Quiz saved to the shared library/),
  ).toBeVisible();
  const library = (
    await (await page.request.get("/api/study/researcher/quiz-library")).json()
  ).quizzes as { id: string; title: string }[];
  const saved = library.find((item) => item.title === material.title)!;
  expect(saved).toBeTruthy();
  for (const condition of ["baseline", "focusflow"] as const) {
    const participantContext = await browser.newContext();
    try {
      const participant = await participantContext.newPage();
      await register(participant, `Rainwater ${condition}`);
      const participantId = await consent(participant);
      expect(
        (
          await page.request.post("/api/study/assign", {
            headers,
            data: { participantId, condition },
          })
        ).ok(),
      ).toBe(true);
      const docId = (
        await (
          await participant.request.post("/api/documents", {
            headers,
            data: {
              title: "How Cities Manage Rainwater",
              text: material.source,
              format: "txt",
            },
          })
        ).json()
      ).id as string;
      const quiz = (
        await (
          await participant.request.post("/api/study/quizzes", {
            headers,
            data: { docId, sharing: true },
          })
        ).json()
      ).quiz as { id: string };
      await page
        .getByRole("button", { name: "Refresh study data", exact: true })
        .click();
      await page
        .getByRole("button", { name: `Review quiz ${quiz.id}`, exact: true })
        .click();
      await page
        .getByRole("combobox", {
          name: "Saved quiz for this reading",
          exact: true,
        })
        .selectOption(saved.id);
      await page
        .getByRole("button", { name: "Load saved quiz", exact: true })
        .click();
      await expect(
        page.getByRole("textbox", { name: "Question 1 wording", exact: true }),
      ).toHaveValue(material.content.questions[0]!.prompt);
      await expect(
        page.getByRole("checkbox", { name: /I checked every question/ }),
      ).not.toBeChecked();
      await page
        .getByRole("checkbox", { name: /I checked every question/ })
        .check();
      await page
        .getByRole("button", { name: "Approve reviewed quiz", exact: true })
        .click();
      await expect(
        page.getByText("Quiz approved and frozen for assessment.", {
          exact: true,
        }),
      ).toBeVisible();
      if (condition === "baseline") {
        await page
          .getByRole("textbox", { name: "Saved quiz name", exact: true })
          .fill("Researcher saved rainwater copy");
        await page
          .getByRole("region", {
            name: "Review comprehension quiz",
            exact: true,
          })
          .getByRole("checkbox", { name: /I have permission to reuse/ })
          .check();
        await page
          .getByRole("button", { name: "Save to quiz library", exact: true })
          .click();
        await expect(
          page.getByText("Approved quiz saved to the shared library.", {
            exact: true,
          }),
        ).toBeVisible();
      }
      const session = await (
        await participant.request.post("/api/study/sessions", {
          headers,
          data: { action: "start", selection: { docId, taskId: null } },
        })
      ).json();
      expect(session.session.condition).toBe(condition);
      const sessionId = session.session.id as string;
      expect(
        (
          await participant.request.post("/api/study/sessions", {
            headers,
            data: { action: "finish", sessionId },
          })
        ).ok(),
      ).toBe(true);
      const publicQuiz = (
        await (
          await participant.request.get(
            `/api/study/quiz?sessionId=${sessionId}`,
          )
        ).json()
      ).quiz;
      expect(publicQuiz.questions).toEqual(
        material.content.questions.map(({ prompt, options }) => ({
          prompt,
          options,
        })),
      );
      expect(JSON.stringify(publicQuiz)).not.toContain('"answer"');
      expect(
        (
          await participant.request.post("/api/study/quiz", {
            headers,
            data: {
              action: "submit",
              sessionId,
              answers: material.content.questions.map(
                (question) => question.answer,
              ),
            },
          })
        ).ok(),
      ).toBe(true);
      expect(
        (
          await participant.request.post("/api/study/sessions", {
            headers,
            data: {
              action: "tlx",
              sessionId,
              ratings: {
                mentalDemand: 20,
                physicalDemand: 0,
                temporalDemand: 10,
                performance: 10,
                effort: 20,
                frustration: 0,
              },
            },
          })
        ).ok(),
      ).toBe(true);
      const csv = await (
        await page.request.get("/api/study/export?kind=responses")
      ).text();
      expect(csv).toContain(
        [condition, quiz.id, 1, 3, 0, 2, 1, 5, 0, saved.id]
          .map((value) => `"${value}"`)
          .join(","),
      );
    } finally {
      await participantContext.close();
    }
  }
  const remove = page.getByRole("button", {
    name: `Delete saved quiz ${material.title}`,
    exact: true,
  });
  await remove.click();
  await expect(
    page.getByRole("button", { name: "Delete saved quiz", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Cancel quiz deletion", exact: true })
    .click();
  await expect(remove).toBeFocused();
  await remove.click();
  await page
    .getByRole("button", { name: "Delete saved quiz", exact: true })
    .click();
  await expect(
    page.getByText(
      "Saved quiz deleted. Existing participant copies and scores are preserved.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(remove).toHaveCount(0);
  expect(
    await (await page.request.get("/api/study/export?kind=responses")).text(),
  ).toContain(saved.id);
  expect(generated).toBe(0);
});

for (const condition of ["baseline", "focusflow"] as const)
  test(`study: ${condition} enrollment, owned upload review, session, assessment and private exports`, async ({
    browser,
    page,
  }) => {
    test.setTimeout(120000);
    const researchContext = await browser.newContext();
    const research = await researchContext.newPage();
    try {
      await researcher(research);
      await register(page, "PRIVATE PARTICIPANT NAME");
      const documentResponse = await page.request.post("/api/documents", {
        headers,
        data: { title: "PRIVATE UPLOAD TITLE", text, format: "paste" },
      });
      const docId = (await documentResponse.json()).id as string;
      const personalDocResponse = await page.request.post("/api/documents", {
        headers,
        data: {
          title: "PERSONAL READING OUTSIDE STUDY",
          text,
          format: "paste",
        },
      });
      const personalDocId = (await personalDocResponse.json()).id as string;
      const taskResponse = await page.request.post("/api/tasks", {
        headers,
        data: {
          title: "PRIVATE TASK TITLE",
          source: "manual",
          steps: [{ text: "PRIVATE STEP WORDING", estMinutes: 5 }],
        },
      });
      const task = (await taskResponse.json()).task;
      const participantId = await consent(page);
      expect(
        (await page.request.get("/api/study/export?kind=events")).status(),
      ).toBe(403);
      expect((await page.request.get("/api/study/researcher")).status()).toBe(
        403,
      );
      await research
        .getByRole("button", { name: "Refresh study data", exact: true })
        .click();
      await research
        .getByRole("combobox", {
          name: `Assign condition for ${participantId}`,
          exact: true,
        })
        .selectOption(condition);
      await research
        .getByRole("button", {
          name: `Assign participant ${participantId}`,
          exact: true,
        })
        .click();
      await expect(
        research.getByRole("combobox", {
          name: `Assign condition for ${participantId}`,
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        (
          await page.request.patch("/api/settings", {
            headers,
            data: {
              ...defaultSettings,
              fontSize: 24,
              bionic: true,
              theme: "dark",
            },
          })
        ).ok(),
      ).toBe(true);
      await page.goto(`/read/${docId}`);
      await expect(
        page.getByRole("switch", { name: "Bionic text", exact: true }),
      ).toBeChecked();
      await expect(
        page.getByRole("slider", { name: "Font size", exact: true }),
      ).toHaveValue("24");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.getByRole("link", { name: "Study", exact: true }).click();
      await expect(page).toHaveURL(/\/study$/);
      await page.reload();
      await page
        .getByRole("combobox", { name: /Study reading/ })
        .selectOption(docId);
      await page
        .getByRole("checkbox", { name: /Share the first up to 20,000/ })
        .check();
      await page
        .getByRole("button", {
          name: "Share excerpt and request quiz",
          exact: true,
        })
        .click();
      await expect(page.getByText(/Reading excerpt submitted/)).toBeVisible();
      const quizId = (
        await (await page.request.get("/api/study/quizzes")).json()
      ).quizzes[0].id as string;
      expect(
        (
          await page.request.get(`/api/study/researcher/quizzes/${quizId}`)
        ).status(),
      ).toBe(403);
      await research
        .getByRole("button", { name: "Refresh study data", exact: true })
        .click();
      await research
        .getByRole("button", { name: `Review quiz ${quizId}`, exact: true })
        .click();
      await expect(
        research.getByRole("region", {
          name: "Shared reading excerpt",
          exact: true,
        }),
      ).toHaveText(text);
      for (let index = 1; index <= 5; index++) {
        await research
          .getByRole("textbox", {
            name: `Question ${index} wording`,
            exact: true,
          })
          .fill(`Which statement is supported by the reading, item ${index}?`);
        for (const [option, value] of [
          "Brief information storage",
          "A guaranteed medical cure",
          "An invented law",
          "No subject is discussed",
        ].entries())
          await research
            .getByRole("textbox", {
              name: `Question ${index} option ${option + 1}`,
              exact: true,
            })
            .fill(value);
        await research
          .getByRole("textbox", {
            name: `Question ${index} explanation`,
            exact: true,
          })
          .fill("The reading says information is held briefly.");
        await research
          .getByRole("textbox", {
            name: `Question ${index} exact source quote`,
            exact: true,
          })
          .fill("Working memory holds information briefly.");
      }
      await research
        .getByRole("button", { name: "Save quiz draft", exact: true })
        .click();
      await expect(
        research.getByText("Draft saved.", { exact: true }),
      ).toBeVisible();
      await research
        .getByRole("checkbox", { name: /I checked every question/ })
        .check();
      await research
        .getByRole("button", { name: "Approve reviewed quiz", exact: true })
        .click();
      await expect(
        research.getByText("Quiz approved and frozen for assessment.", {
          exact: true,
        }),
      ).toBeVisible();
      await page.reload();
      await page
        .getByRole("combobox", { name: /Study reading/ })
        .selectOption(docId);
      await page
        .getByRole("combobox", { name: /Study task/ })
        .selectOption(task.id);
      await page
        .getByRole("button", { name: "Start study session", exact: true })
        .click();
      await expect(
        page.getByRole("button", {
          name: "Finish session and assess",
          exact: true,
        }),
      ).toBeVisible();
      const sessionId = (await (await page.request.get("/api/study")).json())
        .session.id as string;
      expect(
        (
          await page.request.get(`/api/study/quiz?sessionId=${sessionId}`)
        ).status(),
      ).toBe(403);
      await page.bringToFront();
      const heartbeat = page.waitForRequest(
        (request) =>
          request.url().endsWith("/api/telemetry") &&
          !!request
            .postDataJSON()
            ?.events?.some(
              (event: { type: string; payload: { active?: boolean } }) =>
                event.type === "study_activity" && event.payload.active,
            ),
      );
      await page
        .getByRole("link", { name: "Open study reading", exact: true })
        .click();
      await heartbeat;
      if (condition === "baseline") {
        await expect(page.locator("[data-density]")).toHaveCount(0);
        await expect(
          page.getByRole("switch", { name: "Bionic text", exact: true }),
        ).toHaveCount(0);
        await expect(page.locator("html")).toHaveAttribute(
          "data-theme",
          "light",
        );
      }
      // Client-side navigation must use personal preferences without changing the study assignment.
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "My documents", exact: true })
        .click();
      await page
        .getByRole("link", { name: /PERSONAL READING OUTSIDE STUDY/ })
        .click();
      await expect(
        page.getByRole("switch", { name: "Bionic text", exact: true }),
      ).toBeChecked();
      await expect(
        page.getByRole("slider", { name: "Font size", exact: true }),
      ).toHaveValue("24");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "My documents", exact: true })
        .click();
      await page.getByRole("link", { name: /PRIVATE UPLOAD TITLE/ }).click();
      if (condition === "baseline")
        await expect(
          page.getByRole("switch", { name: "Bionic text", exact: true }),
        ).toHaveCount(0);
      await page.goto(`/tasks/${task.id}`);
      await page
        .getByRole("checkbox", { name: "Complete step 1", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: "Complete step 1", exact: true }),
      ).toBeChecked();
      await page
        .getByRole("link", { name: "Finish study session", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Finish session and assess", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "Post-session workload · Raw TLX",
          exact: true,
        }),
      ).toBeVisible();
      await accessible(page);
      await expect(
        page.getByRole("heading", {
          name: "Post-session workload · Raw TLX",
          exact: true,
        }),
      ).toBeFocused();
      await expect(
        page.getByRole("combobox", { name: "Performance", exact: true }),
      ).toHaveAccessibleDescription(
        /How successful.*0 = Perfect.*100 = Failure/i,
      );
      // Finish restores FocusFlow before the workload form or quiz is submitted.
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "My documents", exact: true })
        .click();
      await page.getByRole("link", { name: /PRIVATE UPLOAD TITLE/ }).click();
      await expect(
        page.getByRole("switch", { name: "Bionic text", exact: true }),
      ).toBeChecked();
      await expect(
        page.getByRole("slider", { name: "Font size", exact: true }),
      ).toHaveValue("24");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.getByRole("link", { name: "Study", exact: true }).click();
      for (const label of [
        "Mental demand",
        "Physical demand",
        "Time pressure",
        "Performance",
        "Effort",
        "Frustration",
      ]) {
        await expect(
          page.getByRole("combobox", { name: label, exact: true }),
        ).toHaveValue("");
        await page
          .getByRole("combobox", { name: label, exact: true })
          .selectOption("35");
      }
      await page
        .getByRole("button", { name: "Submit workload ratings", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "Reading comprehension",
          exact: true,
        }),
      ).toBeFocused();
      for (let index = 0; index < 5; index++)
        await page
          .getByRole("radio", {
            name: "Brief information storage",
            exact: true,
          })
          .nth(index)
          .check();
      await page
        .getByRole("button", { name: "Submit quiz answers", exact: true })
        .click();
      await expect(
        page.getByText("Your study session and assessment have been saved.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: "Your study participation",
          exact: true,
        }),
      ).toBeFocused();
      await research
        .getByRole("button", { name: "Refresh study data", exact: true })
        .click();
      const downloadPromise = research.waitForEvent("download");
      await research
        .getByRole("link", { name: "Download sessions CSV", exact: true })
        .click();
      const download = await downloadPromise;
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();
      const csv = readFileSync(downloadPath!, "utf8");
      expect(csv).toContain(participantId);
      expect(csv).toContain('"35"');
      for (const value of [
        "PRIVATE PARTICIPANT NAME",
        "PRIVATE UPLOAD TITLE",
        "PRIVATE TASK TITLE",
        "PRIVATE STEP WORDING",
        text,
      ])
        expect(csv).not.toContain(value);
      const events = await (
        await research.request.get("/api/study/export?kind=events")
      ).text();
      expect(events).toContain("study_activity");
      expect(events).not.toContain(text);
      expect(events).not.toContain(personalDocId);
      const trash = research.getByRole("button", {
        name: `Delete session ${sessionId} and measurements`,
        exact: true,
      });
      await trash.focus();
      await trash.press("Enter");
      const confirmDelete = research.getByRole("button", {
        name: "Delete session",
        exact: true,
      });
      await expect(confirmDelete).toBeFocused();
      await accessible(research);
      await research
        .getByRole("button", { name: "Cancel deletion", exact: true })
        .click();
      await expect(trash).toBeFocused();
      for (const theme of ["dark", "contrast", "light"] as const) {
        expect(
          (
            await research.request.patch("/api/settings", {
              headers,
              data: { ...defaultSettings, theme },
            })
          ).ok(),
        ).toBe(true);
        await research.reload();
        await trash.click();
        await accessible(research);
        await research
          .getByRole("button", { name: "Cancel deletion", exact: true })
          .click();
        await expect(trash).toBeFocused();
      }
      expect(
        await (
          await research.request.get("/api/study/export?kind=sessions")
        ).text(),
      ).toContain(sessionId);
      await trash.press("Enter");
      await confirmDelete.press("Enter");
      await expect(trash).toHaveCount(0);
      await expect(
        research.getByRole("heading", {
          name: "Sessions & measurements",
          exact: true,
        }),
      ).toBeFocused();
      await expect(
        research
          .getByRole("status")
          .filter({ hasText: "Session and its measurements deleted." }),
      ).toBeVisible();
      for (const kind of ["sessions", "events", "responses"])
        expect(
          await (
            await research.request.get(`/api/study/export?kind=${kind}`)
          ).text(),
        ).not.toContain(sessionId);
      await accessible(research);
      await page
        .getByRole("checkbox", {
          name: "I want to withdraw from this study.",
          exact: true,
        })
        .check();
      await page
        .getByRole("button", { name: "Withdraw from study", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "You have withdrawn from the study",
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await (
          await research.request.get("/api/study/export?kind=sessions")
        ).text(),
      ).not.toContain(participantId);
      await expect(
        page.getByRole("link", { name: "Return to my documents", exact: true }),
      ).toHaveCount(0);
      await accessible(page);
      const withdrawn = await (await page.request.get("/api/study")).json();
      const config = (
        await (await research.request.get("/api/study/researcher")).json()
      ).config;
      const { version: configVersion, ...settings } = config;
      const closed = await research.request.patch("/api/study/config", {
        headers,
        data: {
          version: configVersion,
          config: { ...settings, enrollmentOpen: false },
        },
      });
      expect(closed.ok()).toBe(true);
      const closedStatus = await closed.json();
      await page.reload();
      await expect(
        page.getByRole("button", { name: "Rejoin study", exact: true }),
      ).toBeDisabled();
      expect(
        (
          await page.request.post("/api/study/consent", {
            headers,
            data: {
              action: "rejoin",
              version: closedStatus.config.version,
              agreed: true,
              adult: true,
              sharing: true,
            },
          })
        ).status(),
      ).toBe(409);
      expect(
        (
          await research.request.patch("/api/study/config", {
            headers,
            data: {
              version: closedStatus.config.version,
              config: { ...settings, enrollmentOpen: true },
            },
          })
        ).ok(),
      ).toBe(true);
      await page.reload();
      const rejoin = page.getByRole("button", {
        name: "Rejoin study",
        exact: true,
      });
      await rejoin.focus();
      await rejoin.press("Enter");
      await expect(
        page.getByRole("heading", { name: "Rejoin study", exact: true }),
      ).toBeFocused();
      await expect(
        page.getByRole("button", {
          name: "Agree and rejoin study",
          exact: true,
        }),
      ).toBeDisabled();
      expect(
        (await (await page.request.get("/api/study")).json()).enrollment
          .withdrawnAt,
      ).toBe(withdrawn.enrollment.withdrawnAt);
      await accessible(page);
      await page
        .getByRole("checkbox", { name: "I am 18 or older.", exact: true })
        .check();
      const latest = (
        await (await research.request.get("/api/study/researcher")).json()
      ).config;
      const { version: latestVersion, ...latestSettings } = latest;
      expect(
        (
          await research.request.patch("/api/study/config", {
            headers,
            data: {
              version: latestVersion,
              config: {
                ...latestSettings,
                consentText: `${latestSettings.consentText}\nUpdated study information for returning participants.`,
              },
            },
          })
        ).ok(),
      ).toBe(true);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(
        page.getByRole("checkbox", { name: "I am 18 or older.", exact: true }),
      ).not.toBeChecked();
      await expect(
        page.getByText(/Updated study information for returning participants/),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Cancel rejoining", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "You have withdrawn from the study",
          exact: true,
        }),
      ).toBeFocused();
      await page
        .getByRole("button", { name: "Rejoin study", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: "I am 18 or older.", exact: true }),
      ).not.toBeChecked();
      await page
        .getByRole("checkbox", { name: "I am 18 or older.", exact: true })
        .check();
      await page
        .getByRole("checkbox", {
          name: /I understand that requesting a study quiz/,
        })
        .check();
      await page
        .getByRole("checkbox", { name: /I have read this information/ })
        .check();
      const agree = page.getByRole("button", {
        name: "Agree and rejoin study",
        exact: true,
      });
      await agree.focus();
      await agree.press("Enter");
      await expect(
        page.getByRole("heading", {
          name: "Your study participation",
          exact: true,
        }),
      ).toBeFocused();
      await expect(
        page.getByText("Waiting for researcher assignment", { exact: true }),
      ).toBeVisible();
      const rejoined = await (await page.request.get("/api/study")).json();
      expect(rejoined.participantId).toBe(participantId);
      expect(rejoined.enrollment.withdrawnAt).toBeNull();
      expect(rejoined.session).toBeNull();
      expect(
        (await (await page.request.get("/api/study/quizzes")).json()).quizzes,
      ).toEqual([]);
      expect(
        await (
          await research.request.get("/api/study/export?kind=sessions")
        ).text(),
      ).not.toContain(participantId);
      await accessible(page);
      await research
        .getByRole("button", { name: "Refresh study data", exact: true })
        .click();
      await expect(
        research.getByRole("heading", {
          name: "Review comprehension quiz",
          exact: true,
        }),
      ).toHaveCount(0);
      await accessible(research);
      expect((await page.request.get(`/read/${docId}`)).ok()).toBe(true);
      await research.evaluate(() => window.scrollTo(0, 0));
      await research.screenshot({
        path: `.data/phase4-researcher-${condition}.png`,
        fullPage: true,
      });
    } finally {
      const statusResponse = await page.request
        .get("/api/study")
        .catch(() => null);
      if (statusResponse?.ok()) {
        const current = await statusResponse.json();
        if (current.session)
          await research.request
            .post("/api/study/researcher/sessions", {
              headers,
              data: { sessionId: current.session.id, action: "abandon" },
            })
            .catch(() => null);
      }
      await researchContext.close();
    }
  });

test("study: quiz generation shows failures, refreshes its version and can be retried", async ({
  page,
}) => {
  await researcher(page);
  const quizId = randomUUID();
  const participantId = randomUUID();
  const content = {
    questions: Array.from({ length: 5 }, (_, index) => ({
      prompt: `Which statement is supported by the reading, item ${index + 1}?`,
      options: [
        "Brief information storage",
        "An invented theory",
        "Permanent storage only",
        "No claim is made",
      ],
      answer: 0,
      explanation: "The reading describes brief storage.",
      sourceQuote: "Working memory holds information briefly.",
    })),
  };
  let quiz = {
    id: quizId,
    participantId,
    source: text,
    status: "requested",
    version: 0,
    content: null as typeof content | null,
  };
  const dashboard = await (
    await page.request.get("/api/study/researcher")
  ).json();
  await page.route("**/api/study/researcher", async (route) => {
    await route.fulfill({
      json: {
        ...dashboard,
        quizzes: [
          {
            id: quizId,
            participantId,
            status: quiz.status,
            version: quiz.version,
            characters: text.length,
          },
        ],
      },
    });
  });
  const path = `/api/study/researcher/quizzes/${quizId}`;
  await page.route(`**${path}`, (route) => route.fulfill({ json: { quiz } }));
  const versions: number[] = [];
  let releaseGeneration!: () => void;
  const pendingGeneration = new Promise<void>((resolve) => {
    releaseGeneration = resolve;
  });
  await page.route(`**${path}/generate`, async (route) => {
    versions.push(route.request().postDataJSON().version);
    if (versions.length === 1) {
      await pendingGeneration;
      // A failed provider call still increments the server's claim version.
      quiz = { ...quiz, version: 1 };
      await route.fulfill({
        status: 503,
        json: { error: "AI could not return a complete quiz. Try again." },
      });
    } else {
      quiz = { ...quiz, status: "draft", version: 3, content };
      await route.fulfill({ json: { quiz } });
    }
  });
  await page
    .getByRole("button", { name: "Refresh study data", exact: true })
    .click();
  await page
    .getByRole("button", { name: `Review quiz ${quizId}`, exact: true })
    .click();
  const review = page.getByRole("region", {
    name: "Review comprehension quiz",
    exact: true,
  });
  const generate = review.getByRole("button", {
    name: "Generate AI quiz draft",
    exact: true,
  });
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().endsWith(path) && response.request().method() === "GET",
  );
  await generate.click();
  const pending = page.getByRole("button", {
    name: "Generating quiz draft…",
    exact: true,
  });
  await expect(pending).toBeDisabled();
  await expect(pending).toHaveAttribute("aria-busy", "true");
  releaseGeneration();
  await refreshed;
  await expect(
    page.getByRole("region", { name: "Shared reading excerpt", exact: true }),
  ).toBeVisible();
  await expect(review.getByRole("alert")).toHaveText(
    "AI could not return a complete quiz. Try again.",
  );
  // A retry must use the refreshed version, not the stale version from before failure.
  await generate.click();
  await expect(
    page.getByRole("textbox", { name: "Question 1 wording", exact: true }),
  ).toHaveValue(content.questions[0]!.prompt);
  await expect(review.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(/AI draft ready/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve reviewed quiz", exact: true }),
  ).toBeDisabled();
  expect(versions).toEqual([0, 1]);
  await page.unrouteAll({ behavior: "wait" });
});

test("study: consent and post-session controls fit mobile and pass all themes", async ({
  page,
}) => {
  await register(page, "Mobile participant");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark", "contrast"] as const) {
    expect(
      (
        await page.request.patch("/api/settings", {
          headers,
          data: { ...defaultSettings, theme },
        })
      ).ok(),
    ).toBe(true);
    await page.goto("/study");
    await expect(
      page.getByRole("heading", { name: "Study participation", exact: true }),
    ).toBeVisible();
    await accessible(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `.data/phase4-consent-${theme}.png`,
      fullPage: true,
    });
  }
});
