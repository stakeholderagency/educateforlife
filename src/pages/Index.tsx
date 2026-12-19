import Navbar from "@/components/Navbar";
import HeroSection from "@/components/HeroSection";
import SocialProofSection from "@/components/SocialProofSection";
import AboutSection from "@/components/AboutSection";
import FeaturesSection from "@/components/FeaturesSection";
import VisionSection from "@/components/VisionSection";
import CTASection from "@/components/CTASection";
import Footer from "@/components/Footer";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

const Index = () => {
  const { user, loading } = useAuth();
  const location = useLocation();
  // Signed-in members who arrive at the site land on the Hub. "default" is the
  // key of the first page of a visit, so the logo and in-app links to "/" still
  // show this page.
  const arriving = location.key === "default";
  if (arriving && loading) return <div className="min-h-screen bg-background" />;
  if (arriving && user) return <Navigate to="/hub" replace />;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <HeroSection />

      <SocialProofSection />
      <AboutSection />
      <FeaturesSection />
      <VisionSection />
      <CTASection />
      <Footer />
    </div>
  );
};

export default Index;
