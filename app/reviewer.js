// The signed-in reviewer's token, kept in this tab's sessionStorage: gone when the tab closes, never seen by other
// tabs. The dashboard keeps it only to send it; the API checks it on every change.

import { useSyncExternalStore } from "react";

const TOKEN_KEY = "reviewerToken";
const NAME_KEY = "reviewerName";
const listeners = new Set(); // the components showing the reviewer, told when someone signs in or out

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// `name` is the one the API gave for the token (GET /reviewer): the name the governance history records.
export function signIn(token, name) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(NAME_KEY, name);
  notify();
}

export function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(NAME_KEY);
  notify();
}

// The signed-in reviewer, {token, name}, or null. sessionStorage lives outside React, and doesn't exist while Next.js
// renders a page on the server, so it is read through useSyncExternalStore: signed out on the server and while the
// page hydrates, then the stored value. Each read returns a string, never a new object, which is how React tells
// that nothing changed between two reads.
export function useReviewer() {
  const token = useSyncExternalStore(subscribe, () => sessionStorage.getItem(TOKEN_KEY), () => null);
  const name = useSyncExternalStore(subscribe, () => sessionStorage.getItem(NAME_KEY), () => null);
  return token ? { token, name } : null;
}
