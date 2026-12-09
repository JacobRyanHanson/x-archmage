/** Fixture HostStatus values: the host panel in each of its states (hostFixtures.tsx shows them). */
import type { HostStatus, HostStep } from '@/bridge/types';

const step = (state: HostStep['state'], message: string): HostStep => ({ state, message });

const BASE: HostStatus = {
  phase: 'idle',
  message: 'Not hosting.',
  server: step('idle', 'Not running.'),
  router: step('idle', 'Not checked yet.'),
  firewall: step('idle', 'Not checked yet.'),
  lanAddresses: [],
  externalAddress: null,
  internetReady: false,
  port: 17171,
  secondaryPort: 17179,
  advice: null,
  logFile: null,
};

const LAN = ['192.168.1.23'];
const ROUTER_OK = step('ok', 'Forwarded TCP ports 17171 and 17179 to 192.168.1.23 on FRITZ!Box 7590.');
const FIREWALL_OK = step('ok', 'Allowed TCP ports 17171 and 17179 through Windows Defender Firewall.');
const RUNNING = step('ok', 'Running on port 17171.');

export const HOST_FIXTURES: Record<string, { label: string; status: HostStatus | null; open: boolean }> = {
  'host-entry': { label: 'Host — the "Host a server" entry on the home screen', status: BASE, open: false },
  'host-entry-running': {
    label: 'Host — home screen while hosting',
    status: { ...BASE, phase: 'running', message: 'Hosting.', server: RUNNING, port: 17171 },
    open: false,
  },
  'host-idle': { label: 'Host — panel before starting (ports, what happens)', status: BASE, open: true },
  'host-starting': {
    label: 'Host — starting (router and firewall at work)',
    status: {
      ...BASE,
      phase: 'starting',
      message: 'Starting your server…',
      server: step('working', 'Starting the server…'),
      router: step('working', 'Looking for your router…'),
      firewall: step('working', 'Checking the firewall…'),
      lanAddresses: LAN,
    },
    open: true,
  },
  'host-preparing': {
    label: 'Host — preparing cards (first start)',
    status: {
      ...BASE,
      phase: 'preparingCards',
      message: 'Preparing cards (first start takes a minute or two)…',
      server: step('working', 'Preparing cards (first start takes a minute or two)…'),
      router: ROUTER_OK,
      firewall: FIREWALL_OK,
      lanAddresses: LAN,
      externalAddress: '84.152.31.7',
      internetReady: true,
    },
    open: true,
  },
  'host-running': {
    label: 'Host — running, router forwarded (internet and home addresses)',
    status: {
      ...BASE,
      phase: 'running',
      message: 'Hosting.',
      server: RUNNING,
      router: ROUTER_OK,
      firewall: FIREWALL_OK,
      lanAddresses: LAN,
      externalAddress: '84.152.31.7',
      internetReady: true,
    },
    open: true,
  },
  'host-no-upnp': {
    label: 'Host — running, router without UPnP (manual forwarding)',
    status: {
      ...BASE,
      phase: 'running',
      message: 'Hosting.',
      server: RUNNING,
      router: step(
        'warning',
        "Your router didn't answer: automatic port forwarding (UPnP) is off or not supported.",
      ),
      firewall: FIREWALL_OK,
      lanAddresses: LAN,
      advice:
        "Friends on your home network can join at 192.168.1.23:17171. For friends elsewhere, open your router's settings and forward TCP ports 17171 and 17179 to 192.168.1.23 (or turn on UPnP there and host again). If you can't, have a friend host instead.",
    },
    open: true,
  },
  'host-cgnat': {
    label: 'Host — running behind carrier-grade NAT (have a friend host)',
    status: {
      ...BASE,
      phase: 'running',
      message: 'Hosting.',
      server: RUNNING,
      router: step(
        'warning',
        "Forwarded TCP ports 17171 and 17179 to 192.168.1.23 on Archer AX55. But your internet provider shares your internet address with other customers (carrier-grade NAT), so friends on the internet can't reach it.",
      ),
      firewall: FIREWALL_OK,
      lanAddresses: LAN,
      externalAddress: '100.72.14.9',
      advice:
        'Your internet provider gives your router a shared address (100.72.14.9), so nobody on the internet can connect to a server here. Friends on your home network can still join at 192.168.1.23:17171. To play with friends elsewhere, have one of them host, or ask your provider for a public IPv4 address.',
    },
    open: true,
  },
  'host-double-nat': {
    label: 'Host — running behind two routers (double NAT)',
    status: {
      ...BASE,
      phase: 'running',
      message: 'Hosting.',
      server: RUNNING,
      router: step(
        'warning',
        "Forwarded TCP ports 17171 and 17179 to 192.168.1.23 on Archer AX55. But your router is itself behind another router (double NAT), so friends on the internet can't reach it yet.",
      ),
      firewall: FIREWALL_OK,
      lanAddresses: LAN,
      externalAddress: '192.168.0.4',
      advice:
        "Your router's internet address (192.168.0.4) is a private one: it is connected through another router, usually your provider's modem. Forward TCP ports 17171 and 17179 on that outer device to this router too, or put one of them in bridge mode. Friends on your home network can still join at 192.168.1.23:17171. Otherwise, have a friend host.",
    },
    open: true,
  },
  'host-firewall': {
    label: 'Host — waiting for permission to change the firewall',
    status: {
      ...BASE,
      phase: 'starting',
      message: 'Starting your server…',
      server: step('working', 'Starting the server…'),
      router: ROUTER_OK,
      firewall: step(
        'working',
        'Waiting for your permission: allow "Windows Command Processor" in the prompt to let friends in through the firewall.',
      ),
      lanAddresses: LAN,
      externalAddress: '84.152.31.7',
      internetReady: true,
    },
    open: true,
  },
  'host-firewall-declined': {
    label: 'Host — firewall permission declined',
    status: {
      ...BASE,
      phase: 'running',
      message: 'Hosting.',
      server: RUNNING,
      router: ROUTER_OK,
      firewall: step('warning', "The firewall wasn't changed: the permission prompt was declined."),
      lanAddresses: LAN,
      externalAddress: '84.152.31.7',
      internetReady: true,
      advice:
        'Windows Defender Firewall may block friends. Host again and accept the prompt, or run open-ports-windows.cmd from the Archmage folder. If Windows asks whether Java may communicate on networks, choose Allow.',
    },
    open: true,
  },
  'host-failed': {
    label: 'Host — failed (port in use)',
    status: {
      ...BASE,
      phase: 'failed',
      message: "The server couldn't start.",
      server: step(
        'error',
        'Port 17171 is already in use by another program (maybe another XMage server). Choose other ports and try again.',
      ),
      router: step('idle', 'Not checked.'),
      firewall: step('idle', 'Not checked.'),
      lanAddresses: LAN,
      logFile: 'C:\\Users\\Lyra\\AppData\\Local\\Archmage\\server\\server.log',
    },
    open: true,
  },
};
