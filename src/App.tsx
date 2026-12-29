import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import ProfileSetup from "./pages/ProfileSetup";
import Welcome from "./pages/Welcome";
import WelcomeGuard from "./components/WelcomeGuard";
import Me from "./pages/Me";
import Hub from "./pages/Hub";
import EventPage from "./pages/EventPage";
import EventForm from "./pages/EventForm";
import GuestEvent from "./pages/GuestEvent";
import GroupInvite from "./pages/GroupInvite";
import AdminEventHosts from "./pages/AdminEventHosts";
import AdminReports from "./pages/AdminReports";
import AdminBuilderTerms from "./pages/AdminBuilderTerms";
import AdminSeeds from "./pages/AdminSeeds";
import ConfirmSeeds from "./pages/ConfirmSeeds";
import WorkGroupPage from "./pages/WorkGroupPage";
import People from "./pages/People";
import MobileTabBar from "./components/MobileTabBar";
import CommunityOverview from "./pages/CommunityOverview";
import Members from "./pages/Members";
import MemberProfile from "./pages/MemberProfile";
import LegacyMemberProfile from "./pages/LegacyMemberProfile";
import Memorandum from "./pages/Memorandum";
import Programs from "./pages/Programs";
import BuildersApply from "./pages/BuildersApply";
import AdminApplications from "./pages/AdminApplications";
import Admin from "./pages/Admin";
import Timeline from "./pages/Timeline";
import CodeOfConduct from "./pages/CodeOfConduct";
import Townhall from "./pages/Townhall";
import TeamRoom from "./pages/TeamRoom";
import Library from "./pages/Library";
import Chat from "./pages/Chat";
import Skills from "./pages/Skills";
import SkillDetail from "./pages/SkillDetail";
import LegacyActivate from "./pages/LegacyActivate";
import LegacyDecline from "./pages/LegacyDecline";
import AdminRemoved from "./pages/AdminRemoved";
import AdminEditMember from "./pages/AdminEditMember";
import AdminEmails from "./pages/AdminEmails";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <WelcomeGuard />
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/dashboard" element={<Navigate to="/hub" replace />} />
            <Route path="/me" element={<Me />} />
            <Route path="/hub" element={<Hub />} />
            <Route path="/events/new" element={<EventForm />} />
            <Route path="/events/:id" element={<EventPage />} />
            <Route path="/events/:id/edit" element={<EventForm />} />
            <Route path="/guest" element={<GuestEvent />} />
            <Route path="/invite" element={<GroupInvite />} />
            <Route path="/timeline" element={<Timeline />} />
            <Route path="/memorandum" element={<Memorandum />} />
            <Route path="/programs" element={<Programs />} />
            <Route path="/builders/apply" element={<BuildersApply />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/admin/applications" element={<AdminApplications />} />
            <Route path="/admin/removed" element={<AdminRemoved />} />
            <Route path="/admin/emails" element={<AdminEmails />} />
            <Route path="/admin/members/:userId" element={<AdminEditMember />} />
            <Route path="/admin/members/legacy/:legacyId" element={<AdminEditMember />} />
            <Route path="/admin/event-hosts" element={<AdminEventHosts />} />
            <Route path="/admin/reports" element={<AdminReports />} />
            <Route path="/admin/builder-terms" element={<AdminBuilderTerms />} />
            <Route path="/admin/seeds" element={<AdminSeeds />} />
            <Route path="/seeds/confirm/:claimId" element={<ConfirmSeeds />} />
            <Route path="/code-of-conduct" element={<CodeOfConduct />} />
            <Route path="/code-of-conduct/draft" element={<Navigate to="/code-of-conduct" replace />} />
            <Route path="/townhall" element={<Townhall />} />
            <Route path="/teams/:teamId/room" element={<TeamRoom />} />
            <Route path="/groups/:id" element={<WorkGroupPage />} />
            <Route path="/people" element={<People />} />
            <Route path="/library" element={<Library />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/chat/:slug" element={<Chat />} />
            <Route path="/skills" element={<Skills />} />
            <Route path="/skills/:slug" element={<SkillDetail />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/profile/setup" element={<ProfileSetup />} />
            <Route path="/welcome" element={<Welcome />} />
            <Route path="/legacy/activate" element={<LegacyActivate />} />
            <Route path="/legacy/decline" element={<LegacyDecline />} />
            <Route path="/members" element={<CommunityOverview />} />
            <Route path="/members/directory" element={<Members />} />
            <Route path="/members/legacy/:id" element={<LegacyMemberProfile />} />
            <Route path="/members/:userId" element={<MemberProfile />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          <MobileTabBar />
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
