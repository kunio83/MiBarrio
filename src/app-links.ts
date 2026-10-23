import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { applicationOrigin } from './api';
import { memberAppPath } from '../shared/app-links';

export async function listenAppLinks() {
  if (!Capacitor.isNativePlatform()) return () => {};
  const open = (value: string) => {
    const path = memberAppPath(value, applicationOrigin());
    if (!path) return;
    history.replaceState(history.state, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const listener = await App.addListener('appUrlOpen', event => open(event.url));
  try { const launch = await App.getLaunchUrl(); if (launch?.url) open(launch.url); }
  catch { /* Opening MiBarrio normally does not require a launch URL. */ }
  return () => { void listener.remove(); };
}
