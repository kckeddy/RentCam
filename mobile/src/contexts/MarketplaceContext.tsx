import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  getDefaultCameroonLocation,
  requestDeviceGpsLocation,
  type SelectedCameroonLocation,
} from '../services/location';
import {
  fetchSavedPropertyIds,
  toggleSaveProperty,
} from '../services/marketplace';

interface MarketplaceContextValue {
  selectedLocation: SelectedCameroonLocation;
  setSelectedLocation: (loc: SelectedCameroonLocation) => void;
  detectGpsLocation: () => Promise<{ error?: string }>;
  gpsBusy: boolean;
  recentSearches: string[];
  addRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;
  savedIds: string[];
  toggleSave: (propertyId: string) => Promise<{ requiresAuth?: boolean; error?: string }>;
  refreshSavedIds: () => Promise<void>;
}

const MarketplaceContext = createContext<MarketplaceContextValue | undefined>(undefined);

export function MarketplaceProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const [selectedLocation, setSelectedLocation] = useState<SelectedCameroonLocation>(() =>
    getDefaultCameroonLocation(profile?.citySlug),
  );
  const [gpsBusy, setGpsBusy] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);

  useEffect(() => {
    if (profile?.citySlug && selectedLocation.source === 'manual') {
      setSelectedLocation(getDefaultCameroonLocation(profile.citySlug));
    }
  }, [profile?.citySlug, selectedLocation.source]);

  const refreshSavedIds = useCallback(async () => {
    if (!user?.id) {
      setSavedIds([]);
      return;
    }
    const ids = await fetchSavedPropertyIds(user.id);
    setSavedIds(ids);
  }, [user?.id]);

  useEffect(() => {
    refreshSavedIds();
  }, [refreshSavedIds]);

  const detectGpsLocation = async () => {
    setGpsBusy(true);
    const result = await requestDeviceGpsLocation();
    setGpsBusy(false);
    if (result.location) {
      setSelectedLocation(result.location);
      return {};
    }
    return { error: result.error };
  };

  const addRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
  }, []);

  const toggleSave = async (propertyId: string) => {
    if (!user?.id) {
      return { requiresAuth: true };
    }
    const currentlySaved = savedIds.includes(propertyId);
    const res = await toggleSaveProperty(user.id, propertyId, currentlySaved);
    if (res.error) return { error: res.error };

    setSavedIds((prev) =>
      res.saved ? (prev.includes(propertyId) ? prev : [propertyId, ...prev]) : prev.filter((id) => id !== propertyId),
    );
    return {};
  };

  return (
    <MarketplaceContext.Provider
      value={{
        selectedLocation,
        setSelectedLocation,
        detectGpsLocation,
        gpsBusy,
        recentSearches,
        addRecentSearch,
        clearRecentSearches,
        savedIds,
        toggleSave,
        refreshSavedIds,
      }}
    >
      {children}
    </MarketplaceContext.Provider>
  );
}

export function useMarketplace() {
  const ctx = useContext(MarketplaceContext);
  if (!ctx) throw new Error('useMarketplace must be used inside MarketplaceProvider');
  return ctx;
}
