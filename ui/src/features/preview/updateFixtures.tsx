/** The update screen in each of its states, over the home screen, from fixture UpdateStatus values. */
import { useLayoutEffect } from 'react';
import { HomeScreen } from '@/features/home/HomeScreen';
import { useUpdate } from '@/features/update/update-store';
import { UPDATE_FIXTURES } from './updateFixtureData';

/** the home screen with the update store set to a fixture; the bridge's own status is left alone meanwhile */
export function PreviewUpdate({ screen }: { screen: string }) {
  const fixture = UPDATE_FIXTURES[screen]!;
  useLayoutEffect(() => {
    useUpdate.setState({ preview: true, status: fixture.status, dismissed: false });
    return () => useUpdate.setState({ preview: false, status: null, dismissed: false });
  }, [fixture]);
  return <HomeScreen />;
}
