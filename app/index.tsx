import { Redirect } from 'expo-router';

// @ts-ignore -- auth.tsx is resolved without JSX enabled in the current TypeScript configuration.
import { useAuth } from '@/lib/auth';
import React from 'react';

export default function Index() {
  const { user, loading } = useAuth();

  if (loading) {
    return null;
  }

  return user ? <Redirect href="/(app)" /> : <Redirect href="/login" />;
}
