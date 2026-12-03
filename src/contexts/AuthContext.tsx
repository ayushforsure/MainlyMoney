import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Session, User } from '@supabase/supabase-js';
import { UserProfile } from '../types/finance';
import { getSupabaseClient } from '../services/supabase';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  isApproved: boolean;
  isAdmin: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string
  ) => Promise<{ error: string | null; emailConfirmationRequired: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  session: null,
  loading: true,
  isConfigured: false,
  isApproved: false,
  isAdmin: false,
  signIn: async () => ({ error: 'Auth not configured' }),
  signUp: async () => ({ error: 'Auth not configured', emailConfirmationRequired: false }),
  signOut: async () => {},
  resetPassword: async () => ({ error: 'Auth not configured' }),
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isConfigured, setIsConfigured] = useState(false);

  const fetchProfile = useCallback(async (currentSession: Session | null) => {
    if (!currentSession?.user) {
      setProfile(null);
      return;
    }

    try {
      // First try backend authenticated profile endpoint which verifies token with service-role
      const res = await fetch('/api/auth/profile', {
        headers: {
          Authorization: `Bearer ${currentSession.access_token}`,
        },
      });

      if (res.ok) {
        const data = await res.json();
        if (data.profile) {
          setProfile(data.profile);
          return;
        }
      }

      // Fallback: fetch from Supabase table directly via client
      const supabase = await getSupabaseClient();
      if (supabase) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', currentSession.user.id)
          .single();

        if (data) {
          setProfile({
            id: data.id,
            email: data.email,
            fullName: data.full_name,
            role: data.role,
            status: data.status,
            createdAt: data.created_at,
            approvedAt: data.approved_at,
            approvedBy: data.approved_by,
          });
        }
      }
    } catch {
      // In case of network interruption, preserve existing profile state
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      const supabase = await getSupabaseClient();
      if (!mounted) return;

      if (!supabase) {
        setIsConfigured(false);
        setLoading(false);
        return;
      }

      setIsConfigured(true);

      const { data: { session: initialSession } } = await supabase.auth.getSession();
      if (mounted) {
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        if (initialSession) {
          await fetchProfile(initialSession);
        }
        setLoading(false);
      }

      const { data: { subscription } } = supabase.auth.onAuthStateChange(
        async (_event, newSession) => {
          if (!mounted) return;
          setSession(newSession);
          setUser(newSession?.user ?? null);
          if (newSession) {
            await fetchProfile(newSession);
          } else {
            setProfile(null);
          }
          setLoading(false);
        }
      );

      return () => {
        subscription.unsubscribe();
      };
    }

    void initAuth();

    return () => {
      mounted = false;
    };
  }, [fetchProfile]);

  const signIn = async (email: string, password: string) => {
    const supabase = await getSupabaseClient();
    if (!supabase) return { error: 'Authentication service unavailable.' };

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: error.message };
    }

    if (data.session) {
      setSession(data.session);
      setUser(data.user);
      await fetchProfile(data.session);
    }

    return { error: null };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const supabase = await getSupabaseClient();
    if (!supabase) return { error: 'Authentication service unavailable.', emailConfirmationRequired: false };

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
        },
      },
    });

    if (error) {
      return { error: error.message, emailConfirmationRequired: false };
    }

    // Check if email confirmation is required by Supabase
    const confirmationRequired = Boolean(data.user && !data.session);

    if (data.session) {
      setSession(data.session);
      setUser(data.user);
      await fetchProfile(data.session);
    }

    return { error: null, emailConfirmationRequired: confirmationRequired };
  };

  const signOut = async () => {
    const supabase = await getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setSession(null);
    setProfile(null);
  };

  const resetPassword = async (email: string) => {
    const supabase = await getSupabaseClient();
    if (!supabase) return { error: 'Authentication service unavailable.' };

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/#reset-password`,
    });

    if (error) return { error: error.message };
    return { error: null };
  };

  const refreshProfile = async () => {
    if (session) {
      await fetchProfile(session);
    }
  };

  const isApproved = profile?.status === 'approved';
  const isAdmin = profile?.role === 'admin' && profile?.status === 'approved';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        loading,
        isConfigured,
        isApproved,
        isAdmin,
        signIn,
        signUp,
        signOut,
        resetPassword,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

