// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { texts } from "../texts";
import { HomeScreen } from "./home-screen";

/**
 * The two opening actions of the home page (S01) in a real DOM: each must open its form, and the form
 * must call the API. Guards against the bug seen on the live site, where both buttons did nothing.
 * The server side of these calls is tested through HTTP in rooms/*.test.ts; here `fetch` is a stub.
 */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const entry = {
  room: { code: "ABCD", status: "open", players: [] },
  player: { id: "p1", nickname: "שרה" },
};
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  push.mockReset();
  fetchMock = vi.fn(async () => new Response(JSON.stringify(entry), { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("'open a new room' opens the nickname form, and submitting it creates the room and enters it", async () => {
  render(<HomeScreen />);

  fireEvent.click(screen.getByRole("button", { name: texts.home.createRoom }));

  const nickname = screen.getByLabelText(texts.home.nicknameLabel);
  expect(screen.queryByLabelText(texts.home.codeLabel)).toBeNull();
  fireEvent.change(nickname, { target: { value: "שרה" } });
  fireEvent.click(screen.getByRole("button", { name: texts.home.create }));

  await waitFor(() => expect(push).toHaveBeenCalledWith("/room/ABCD"));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(path).toBe("/api/rooms");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toMatchObject({ nickname: "שרה" });
});

it("'join with a code' opens the nickname and code form, and submitting it joins that room", async () => {
  render(<HomeScreen />);

  fireEvent.click(screen.getByRole("button", { name: texts.home.joinWithCode }));

  fireEvent.change(screen.getByLabelText(texts.home.nicknameLabel), { target: { value: "רבקה" } });
  fireEvent.change(screen.getByLabelText(texts.home.codeLabel), { target: { value: "abcd" } });
  fireEvent.click(screen.getByRole("button", { name: texts.home.join }));

  await waitFor(() => expect(push).toHaveBeenCalledWith("/room/ABCD"));
  const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(path).toBe("/api/rooms/ABCD/join");
  expect(JSON.parse(init.body as string)).toMatchObject({ nickname: "רבקה" });
});

it("does not call the server with an empty nickname or a malformed code: it says what is wrong", async () => {
  render(<HomeScreen />);
  fireEvent.click(screen.getByRole("button", { name: texts.home.joinWithCode }));

  fireEvent.click(screen.getByRole("button", { name: texts.home.join }));
  expect(await screen.findByRole("alert")).toBeTruthy();

  fireEvent.change(screen.getByLabelText(texts.home.nicknameLabel), { target: { value: "רבקה" } });
  fireEvent.change(screen.getByLabelText(texts.home.codeLabel), { target: { value: "A1" } });
  fireEvent.click(screen.getByRole("button", { name: texts.home.join }));
  expect((await screen.findByRole("alert")).textContent).toBe(texts.home.codeInvalid);

  expect(fetchMock).not.toHaveBeenCalled();
});

it("'back' returns to the two opening actions", () => {
  render(<HomeScreen />);
  fireEvent.click(screen.getByRole("button", { name: texts.home.createRoom }));

  fireEvent.click(screen.getByRole("button", { name: texts.home.back }));

  expect(screen.getByRole("button", { name: texts.home.createRoom })).toBeTruthy();
  expect(screen.getByRole("button", { name: texts.home.joinWithCode })).toBeTruthy();
});
