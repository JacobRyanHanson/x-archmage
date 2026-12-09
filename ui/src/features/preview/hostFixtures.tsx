/** The host panel in each of its states, over the home screen, from fixture HostStatus values. */
import { useLayoutEffect } from 'react';
import { HomeScreen } from '@/features/home/HomeScreen';
import { useHost } from '@/features/host/host-store';
import { HOST_FIXTURES } from './hostFixtureData';

/** the home screen with the host store set to a fixture; the bridge's own status is left alone meanwhile */
export function PreviewHost({ screen }: { screen: string }) {
  const fixture = HOST_FIXTURES[screen]!;
  useLayoutEffect(() => {
    useHost.setState({
      preview: true,
      status: fixture.status,
      panelOpen: fixture.open,
      error: null,
      appMode: true,
    });
    return () => {
      useHost.setState({ preview: false, status: null, panelOpen: false, appMode: false });
    };
  }, [fixture]);
  return <HomeScreen />;
}
