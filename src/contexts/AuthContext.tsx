import React, { useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useMauticSync } from '@/hooks/useMautic';
import { AuthContext, type UserRole } from './authState';
import type { AdminAccess } from '@/lib/adminAccess';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [userRole, setUserRole] = useState<UserRole>(null);
  const [adminAccess, setAdminAccess] = useState<AdminAccess | null>(null);
  const [isIndian, setIsIndian] = useState(false);
  const [loading, setLoading] = useState(true);
  const { syncContact, addToSegment } = useMauticSync();

  const fetchUserRole = async (userId: string) => {
    const { data } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();
    
    if (data) {
      if (data.role === 'admin') {
        // A sub admin has a permissions row; the main admin has none.
        const { data: perms, error: permsError } = await supabase
          .from('sub_admin_permissions')
          .select('allowed_tabs, can_edit')
          .eq('user_id', userId)
          .maybeSingle();
        setAdminAccess(
          permsError
            // Fail closed: if permissions cannot be read, open no tabs.
            ? { isSubAdmin: true, allowedTabs: [], canEdit: false }
            : perms
              ? { isSubAdmin: true, allowedTabs: perms.allowed_tabs ?? [], canEdit: perms.can_edit === true }
              : { isSubAdmin: false, allowedTabs: [], canEdit: true },
        );
      } else {
        setAdminAccess(null);
      }
      setUserRole(data.role as UserRole);
    } else {
      setAdminAccess(null);
      // Default to author if no role found
      setUserRole('author');
    }
  };

  const fetchUserProfile = async (userId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('is_indian')
      .eq('id', userId)
      .maybeSingle();
    
    if (data) {
      setIsIndian(data.is_indian || false);
    }
  };

  useEffect(() => {
    // Set up auth state listener first
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        
      if (session?.user) {
          // Defer Supabase calls to avoid deadlock
          setTimeout(() => {
            fetchUserRole(session.user.id);
            fetchUserProfile(session.user.id);
            // Sync to Mautic on any login/signup (including Google OAuth)
              if (event === 'SIGNED_IN') {
                const meta = session.user.user_metadata;
                const email = session.user.email || '';
                const fullName = meta?.full_name || meta?.name || '';
                const nameParts = fullName.trim().split(' ');
                syncContact({
                  email,
                  firstname: nameParts[0] || '',
                  lastname: nameParts.slice(1).join(' ') || '',
                  country: meta?.country || '',
                  company: meta?.affiliation || '',
                  phone: meta?.phone || session.user.phone || '',
                  tags: ['signup', 'author'],
                });
              }
          }, 0);
        } else {
          setUserRole(null);
          setAdminAccess(null);
          setIsIndian(false);
        }
        setLoading(false);
      }
    );

    // Then check for existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      
      if (session?.user) {
        fetchUserRole(session.user.id);
        fetchUserProfile(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (
    email: string, 
    password: string, 
    fullName: string, 
    country: string,
    affiliation: string,
    captchaToken: string
  ) => {
    const { data, error } = await supabase.functions.invoke('signup-guard', {
      body: { email, password, fullName, country, affiliation, captchaToken },
    });
    if (error) {
      let message = 'Registration is temporarily unavailable. Please try again later.';
      if ('context' in error && error.context instanceof Response) {
        try { message = (await error.context.json()).error || message; } catch { /* safe default */ }
      }
      return { error: new Error(message) };
    }
    if (!data?.ok) return { error: new Error(data?.error || 'Unable to complete registration.') };

    // Sync contact to Mautic (fire and forget)
    const nameParts = fullName.trim().split(' ');
    syncContact({
      email,
      firstname: nameParts[0] || '',
      lastname: nameParts.slice(1).join(' ') || '',
      country,
      company: affiliation,
      tags: ['signup', 'author'],
    }).then(() => {
      // Add to "New Sign Up" segment after contact is synced
      addToSegment(email, 'New Sign Up');
    });

    // Profile and role are automatically created by database trigger
    return { error: null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setUserRole(null);
    setAdminAccess(null);
    setIsIndian(false);
  };

  return (
    <AuthContext.Provider value={{
      user,
      session,
      userRole,
      adminAccess,
      isIndian,
      loading,
      signUp,
      signIn,
      signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
