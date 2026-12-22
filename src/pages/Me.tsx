import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import { Button } from '@/components/ui/button';
import MemberCard from '@/components/hub/MemberCard';

/** The "Me" tab on phones, where the Hub's right column would sit far below the chat. */
const Me = () => {
  const { user, profile, loading, signOut } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) navigate('/auth');
    if (!loading && user && profile && !profile.onboarding_completed) navigate('/profile/setup');
  }, [user, profile, loading, navigate]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-lg px-4 pb-16 pt-24 md:pt-28">
        <h1 className="mb-4 font-display text-3xl font-bold">Me</h1>
        {loading || !profile
          ? <div className="h-96 animate-pulse rounded-2xl bg-muted" />
          : (
            <>
              <MemberCard />
              <Button variant="outline" className="mt-4 h-12 w-full" onClick={signOut}>
                <LogOut className="mr-2 h-4 w-4" /> Sign out
              </Button>
            </>
          )}
      </main>
    </div>
  );
};

export default Me;
