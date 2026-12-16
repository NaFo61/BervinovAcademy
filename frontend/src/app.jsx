// App shell — router

const useHashRoute = window.useHashRoute;
const Routes = window.Routes;
const TopNav = window.TopNav;
const useAccountStatus = window.useAccountStatus;
const EmailVerificationBanner = window.EmailVerificationBanner;
const Footer = window.Footer;
const AppNoticeHost = window.AppNoticeHost;
const LandingPage = window.LandingPage;
const CatalogPage = window.CatalogPage;
const ProblemPage = window.ProblemPage;
const ProfilePage = window.ProfilePage;
const ProfileEditPage = window.ProfileEditPage;
const AuthPage = window.AuthPage;
const AuthCallbackPage = window.AuthCallbackPage;
const CoursePage = window.CoursePage;
const LearnPage = window.LearnPage;
const MentorPage = window.MentorPage;
const ExamPage = window.ExamPage;
const CallPage = window.CallPage;
const ConferencesPage = window.ConferencesPage;
const LessonsPage = window.LessonsPage;
const IceStatisticsPage = window.IceStatisticsPage;
const MessagesPage = window.MessagesPage;
const ProPage = window.ProPage;
const CertificatePage = window.CertificatePage;
const PlaygroundPage = window.PlaygroundPage;
const WhiteboardPage = window.WhiteboardPage;
const NotFoundPage = window.NotFoundPage;

const NO_FOOTER_ROUTES = new Set([
  Routes.PROBLEM, Routes.AUTH, Routes.AUTH_CALLBACK, Routes.LEARN, Routes.EXAM, Routes.CALL, Routes.PLAYGROUND, Routes.WHITEBOARD, Routes.CERTIFICATE,
]);

function App() {
  const [route, navigate, hashParams] = useHashRoute();
  const account = useAccountStatus();
  const isCallRoute = route === Routes.CALL;
  const isWhiteboardRoute = route === Routes.WHITEBOARD;
  const CallFloatingBar = window.CallFloatingBar;
  const CallAudioBridge = window.CallAudioBridge;

  const Page = {
    [Routes.LANDING]: LandingPage,
    [Routes.CATALOG]: CatalogPage,
    [Routes.COURSE]: CoursePage,
    [Routes.LEARN]: LearnPage,
    [Routes.EXAM]: ExamPage,
    [Routes.PROBLEM]: ProblemPage,
    [Routes.PROFILE]: ProfilePage,
    [Routes.PROFILE_EDIT]: ProfileEditPage,
    [Routes.MENTOR]: MentorPage,
    [Routes.AUTH]: AuthPage,
    [Routes.AUTH_CALLBACK]: AuthCallbackPage,
    [Routes.CALL]: CallPage,
    [Routes.CONFERENCES]: ConferencesPage,
    [Routes.LESSONS]: LessonsPage,
    [Routes.ICE_STATISTICS]: IceStatisticsPage,
    [Routes.MESSAGES]: MessagesPage,
    [Routes.PRO]: ProPage,
    [Routes.CERTIFICATE]: CertificatePage,
    [Routes.PLAYGROUND]: PlaygroundPage,
    [Routes.WHITEBOARD]: WhiteboardPage,
    [Routes.NOT_FOUND]: NotFoundPage || (() => null),
  }[route] || NotFoundPage || LandingPage;

  const pageProps = { navigate, hashParams, route };
  const fullViewportPage = isCallRoute || isWhiteboardRoute;

  return (
    <div className={`${fullViewportPage ? 'h-screen overflow-hidden' : 'min-h-screen'} flex flex-col`}>
      {AppNoticeHost ? <AppNoticeHost /> : null}
      {!isWhiteboardRoute && <TopNav route={route} navigate={navigate} recovery={account?.recovery}/>}
      <EmailVerificationBanner me={account} navigate={navigate}/>
      <main className={`flex-1 min-h-0 ${fullViewportPage ? 'overflow-hidden' : ''}`}>
        <Page {...pageProps}/>
      </main>
      {!NO_FOOTER_ROUTES.has(route) && <Footer navigate={navigate}/>}
      {CallAudioBridge ? <CallAudioBridge /> : null}
      {CallFloatingBar ? <CallFloatingBar navigate={navigate} route={route} /> : null}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);
