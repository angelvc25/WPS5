import { StyleSheet } from 'react-native';

export type ScaleFn = (px: number) => number;

export const createSettingsStyles = (s: ScaleFn) => StyleSheet.create({
  fullScreenContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    backgroundColor: '#0D0D12',
  },
  darkOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 10, 16, 0.34)',
  },
  bottomControlBar: {
    position: 'absolute',
    padding: s(2),
    //bottom: 60,
    left: s(15),
    //right: 72,
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',

  },
  bottomBarText: {
    color: '#FFF',
    fontSize: s(20),
    paddingHorizontal: s(10),
    fontFamily: 'SSTMedium'
  },
  bottomControlBarContainer: {
    //width: 340,
    minWidth: s(270),

    height: s(37),
    //maxWidth: 340,
    position: 'fixed',
    right: s(20),
    bottom: s(20),
    paddingHorizontal: s(22),
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    gap: s(20),
    display: 'flex',
    justifyContent: 'center',
  },
  bottomControlBarContainer2: {
    //width: 340,
    minWidth: s(270),

    height: s(37),
    //maxWidth: 340,
    position: 'fixed',
    left: s(20),
    bottom: s(20),
    paddingHorizontal: s(22),
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    gap: s(20),
    display: 'flex',
    justifyContent: 'center',
  },
  settingsBody: {
    flex: 1,
    paddingTop: s(56),
    paddingHorizontal: s(72),
    paddingBottom: s(60),
  },
  contentWrapper: {
    flex: 1,
  },
  mainHeaderTitle: {
    color: '#FFF',
    fontSize: s(32),
    fontFamily: 'SSTLight',
    marginBottom: s(28),
    letterSpacing: 0.4,
  },
  subScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(30),
    gap: s(16),
  },
  backButtonInline: {
    padding: s(8),
    borderRadius: s(20),
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  subScreenHeaderTitle: {
    color: '#FFF',
    fontSize: s(26),
    fontFamily: 'SSTLight',
  },

  // Pantalla de cuenta online (vista aparte estilo login de consola)
  authSplit: {
    flexDirection: 'row',
    gap: s(48),
    marginTop: s(24),
    alignItems: 'flex-start',
  },
  authBrand: {
    flex: 1,
    paddingTop: s(40),
  },
  authBrandLogo: {
    color: '#FFF',
    fontFamily: 'SSTBold',
    letterSpacing: 4,
    marginBottom: s(16),
  },
  authBrandDesc: {
    color: 'rgba(255,255,255,0.7)',
    fontFamily: 'SSTLight',
    lineHeight: s(26),
  },
  authCardWrap: {
    flex: 1,
    maxWidth: 560,
  },
  authFooter: {
    alignItems: 'center',
    marginTop: s(32),
  },
  authFooterHint: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
    marginBottom: s(12),
  },
  authFooterBtns: {
    flexDirection: 'row',
    gap: s(16),
  },
  authFooterBtn: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 20,
    paddingHorizontal: s(28),
    paddingVertical: s(12),
    borderWidth: 2,
    borderColor: 'transparent',
  },
  authFooterBtnFocused: {
    borderColor: 'rgba(255,255,255,0.9)',
  },
  authFooterBtnText: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
  },

  // Main Vertical List (PS5 style: centered, elongated)
  elongatedListWrap: {
    flex: 1,
    alignItems: 'center',
  },
  psMenuList: {
    width: '88%',
    maxWidth: s(1100),
    borderRightColor: 'rgba(255, 255, 255, 0.16)',
  },
  psMenuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingVertical: s(26),
    paddingHorizontal: s(16),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: s(0),
  },
  psMenuRowFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    //borderColor: 'rgba(255, 255, 255, 0.9)',
  },
  // Contenedor del borde giratorio: se posiciona sobre la fila (inset 0) para
  // poder animar su opacidad sin mover el resto del layout.
  spinningBorderContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    pointerEvents: 'none',
  },
  psMenuRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(18),
  },
  mainMenuItemIcon: {
    width: s(32),
    textAlign: 'center',
  },
  mainMenuUserAvatar: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
  },
  psMenuRowText: {
    color: '#FFFFFF',
    fontSize: s(20),
    fontFamily: 'SSTLight',
    letterSpacing: 0.25,
  },
  psMenuRowTextFocused: {
    color: '#FFF',
    fontFamily: 'SSTLight',
  },

  // Scroll body for sub screens
  scrollBody: {
    paddingBottom: s(60),
  },

  // Section Cards & Controls
  cardSection: {
    marginBottom: s(30),
    paddingBottom: s(20),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  sectionLabel: {
    color: '#9c9b96ff',
    fontSize: s(15),
    fontWeight: '700',
    fontFamily: 'SSTMedium',
    letterSpacing: 1.2,
    marginBottom: s(10),
  },
  pathDesc: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
    lineHeight: s(20),
  },
  actionBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingVertical: s(12),
    paddingHorizontal: s(20),
    borderRadius: 0,
    gap: s(10),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignSelf: 'flex-start',
  },
  actionBtnSecondaryText: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTLight',
    //fontWeight: '600',
  },

  // Toggle rows
  // Margen extra alrededor del contenido para que el borde giratorio, al escalar,
  // no sea recortado por el ScrollView. El margen negativo compensa el padding.
  borderBleedScroll: {
    marginHorizontal: -s(24),
    marginVertical: -s(16),
  },
  borderBleedContent: {
    paddingHorizontal: s(24),
    paddingVertical: s(16),
  },
  toggleRowSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(18),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  toggleRowTitle: {
    color: '#FFF',
    fontSize: s(17),
    paddingHorizontal: s(20),
    fontFamily: 'SSTLight',
    marginBottom: s(4),
  },
  toggleRowDesc: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: s(15),
    paddingHorizontal: s(20),
    fontFamily: 'SSTLight',
    lineHeight: s(18),
  },
  psSwitch: {
    width: s(52),
    height: s(30),
    borderRadius: s(15),
    marginRight: s(20),
    backgroundColor: 'rgba(48, 49, 54, 1)',
    padding: s(3),
    justifyContent: 'center',
  },
  psSwitchActive: {
    backgroundColor: 'rgba(71, 73, 80, 1)',
  },
  psSwitchThumb: {
    width: s(24),
    height: s(24),
    borderRadius: s(12),
    borderWidth: 2,
    borderColor: 'rgba(94, 100, 105, 1)',
    backgroundColor: 'rgba(48, 49, 54, 1)',
  },
  psSwitchThumbActive: {
    transform: [{ translateX: 22 }],
    backgroundColor: '#ffffffff',
    borderColor: 'rgba(255, 255, 255, 1)',
  },

  // Platform/Sync buttons
  syncItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(12),
    paddingHorizontal: s(20),
  },
  syncItemLabel: {
    color: '#E0E0FF',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },
  platformBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(8),
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  platformBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  platformBtnText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
    //fontWeight: '600',
  },
  platformBtnTextActive: {
    color: '#000',
    fontWeight: 'bold',
  },

  // Support / Guide
  supportMessageContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: s(16),
    padding: s(28),
    marginBottom: s(30),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
  },
  supportTextMain: {
    color: '#FFF',
    fontSize: s(22),
    fontFamily: 'SSTLight',
    //fontWeight: '300',
    textAlign: 'center',
    marginBottom: s(10),
  },
  supportTextSub: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
    textAlign: 'center',
    lineHeight: s(22),
    maxWidth: s(600),
  },
  supportLinksRow: {
    flexDirection: 'row',
    gap: s(16),
    marginBottom: s(35),
  },
  supportLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingVertical: s(12),
    paddingHorizontal: s(20),
    borderRadius: s(12),
    gap: s(10),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  supportLinkBtnText: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
    //fontWeight: '600',
  },
  patronsSection: {
    marginTop: s(10),
  },
  patronsListGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(12),
    marginTop: s(12),
  },
  patronCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(10),
    gap: s(8),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  patronName: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: s(14),
    fontFamily: 'SSTMedium',
    //fontWeight: '500',
  },

  // Profile View (Image 2)
  profileBannerContainer: {
    width: '100%',
    height: s(380),
    borderRadius: s(16),
    overflow: 'hidden',
    position: 'relative',
    marginBottom: s(-45),
  },
  profileBannerImage: {
    width: '100%',
    height: '100%',
  },
  profileBannerGradient: {
    width: '100%',
    height: '100%',
  },
  profileBannerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  profileBackButton: {
    position: 'absolute',
    top: s(16),
    left: s(16),
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileHeaderContent: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: s(24),
    marginBottom: s(25),
  },
  profileAvatarWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: s(18),
  },
  profileAvatarCircle: {
    width: s(90),
    height: s(90),
    borderRadius: s(45),
    borderWidth: 3.5,
    backgroundColor: '#1E1E24',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    position: 'relative',
  },
  profileAvatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: s(45),
  },
  profileOnlineDot: {
    position: 'absolute',
    bottom: s(2),
    right: s(2),
    width: s(18),
    height: s(18),
    borderRadius: s(9),
    backgroundColor: '#4CD964',
    borderWidth: 3,
    borderColor: '#0D0D12',
  },
  profileInfoDetails: {
    marginBottom: s(6),
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  profileDisplayName: {
    color: '#FFF',
    fontSize: s(24),
    fontFamily: 'SSTBold',
  },
  profilePlusBadge: {
    width: s(20),
    height: s(20),
    borderRadius: s(10),
    backgroundColor: '#FFCC00',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginTop: s(2),
  },
  profileHandleText: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
  },
  profileHandleSep: {
    color: 'rgba(255, 255, 255, 0.3)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
  },
  profileHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    marginBottom: s(8),
  },
  profileActionButtonRound: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    //backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingVertical: s(10),
    paddingHorizontal: s(18),
    //borderRadius: s(24),
    //borderWidth: 1,
    //borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  profileActionButtonRoundSmall: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  profileActionButtonFocused: {
    //borderColor: '#FFFFFF',
    //backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  profileActionButtonLabel: {
    color: '#FFF',
    fontSize: s(14),
    fontFamily: 'SSTMedium',
  },
  profileTabsBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: s(20),
    paddingHorizontal: s(8),
  },
  profileTabItem: {
    paddingVertical: s(12),
    paddingHorizontal: s(22),
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  profileTabItemActive: {
    borderBottomColor: '#FFFFFF',
  },
  profileTabText: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },
  profileTabTextActive: {
    color: '#FFF',
    fontFamily: 'SSTMedium',
  },
  profilePageContent: {
    paddingBottom: s(48),
  },
  overviewContainer: {
    gap: s(32),
  },

  // ── Barra de estadísticas ──
  statsBar: {
    flexDirection: 'row',
    gap: s(12),
  },
  statCell: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    overflow: 'hidden',
  },
  statCellBody: {
    minHeight: s(96),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(12),
    paddingHorizontal: s(16),
    paddingVertical: s(14),
  },
  statCellBodyTopGame: {
    justifyContent: 'flex-start',
  },
  statCellFooter: {
    paddingVertical: s(10),
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.05)',
  },
  statNumber: {
    color: '#FFF',
    fontSize: s(30),
    fontFamily: 'SSTBold',
  },
  statLabel: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
  },
  topGameThumb: {
    width: s(64),
    height: s(64),
  },
  topGameInfo: {
    flex: 1,
  },
  topGameTitle: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
  },
  topGamePlaytime: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: s(13),
    fontFamily: 'SSTLight',
    marginTop: s(2),
  },

  // ── Secciones (título + contenido) ──
  profileSection: {
    gap: s(14),
  },
  profileSectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  profileSectionTitle: {
    color: '#FFF',
    fontSize: s(22),
    fontFamily: 'SSTBold',
  },
  profileSectionCount: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },
  // Foco compartido por filas, tarjeta "Acerca de" y amigos.
  profileItemFocused: {
    borderColor: '#00D4FF',
    backgroundColor: 'rgba(0, 212, 255, 0.08)',
  },

  // ── Actividad reciente ──
  recentList: {
    gap: s(12),
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(20),
    paddingRight: s(24),
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    overflow: 'hidden',
  },
  recentThumb: {
    width: s(220),
    height: s(112),
  },
  recentInfo: {
    flex: 1,
  },
  recentTitle: {
    color: '#FFF',
    fontSize: s(17),
    fontFamily: 'SSTMedium',
  },
  recentSub: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
    marginTop: s(4),
  },
  recentPlaytime: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
  },

  // ── Biblioteca ──
  libraryScrollContent: {
    gap: s(16),
    paddingVertical: s(10),
    paddingHorizontal: s(6),
  },
  libraryCard: {
    width: s(210),
    gap: s(10),
  },
  libraryCardFocused: {
    transform: [{ scale: 1.03 }],
  },
  libraryCardArt: {
    width: '100%',
    height: s(280),
    borderWidth: 2,
    borderColor: 'transparent',
  },
  libraryCardArtFocused: {
    borderColor: '#00D4FF',
  },
  libraryCardText: {
    paddingHorizontal: s(2),
  },
  libraryCardTitle: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
  },
  libraryCardSub: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: s(13),
    fontFamily: 'SSTLight',
    marginTop: s(2),
  },
  libraryEmpty: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: s(14),
    padding: s(20),
    alignItems: 'center',
  },
  libraryEmptyText: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: s(14),
    fontFamily: 'SSTLight',
  },

  // ── Acerca de ──
  aboutCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: s(14),
    padding: s(20),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  aboutCardTitle: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: s(15),
    fontFamily: 'SSTBold',
    marginBottom: s(8),
  },
  aboutCardText: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },

  // ── Barra fija superior del perfil ──
  profileStickyBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: s(52),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingHorizontal: s(14),
    backgroundColor: '#0D0D12',
    borderBottomLeftRadius: s(14),
    borderBottomRightRadius: s(14),
    zIndex: 10,
  },
  profileStickyBack: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileStickyTitle: {
    color: '#FFF',
    fontSize: s(16),
    fontFamily: 'SSTMedium',
  },

  gamesGridList: {
    gap: s(12),
  },
  gameListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: s(12),
    padding: s(12),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  gameListThumb: {
    width: s(60),
    height: s(60),
    borderRadius: s(8),
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameListInfo: {
    flex: 1,
    marginLeft: s(16),
  },
  gameListTitle: {
    color: '#FFF',
    fontSize: s(16),
    fontFamily: 'SSTMedium',
    marginBottom: s(4),
  },
  gameListSub: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },
  friendsListContainer: {
    gap: s(12),
  },
  friendCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: s(12),
    padding: s(14),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  friendAvatar: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
  },
  friendName: {
    color: '#FFF',
    fontSize: s(16),
    fontFamily: 'SSTMedium',
  },
  friendStatus: {
    color: '#4CD964',
    fontSize: s(12),
    fontFamily: 'SSTLight',
    marginTop: s(2),
  },
  sharedContainer: {
    minHeight: s(180),
  },
  emptyShared: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(50),
  },
  emptySharedText: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
    marginTop: s(12),
  },
  mediaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(14),
  },
  mediaCard: {
    width: s(180),
    borderRadius: s(0),
    overflow: 'visible',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  // Tarjetas grandes de Splash Videos: toda la tarjeta es el elemento
  // enfocable/pulsable (abre el modal de preview), sin botones debajo.
  mediaCardLarge: {
    borderRadius: s(0),
    borderWidth: 2,
    borderColor: 'transparent',
    position: 'relative',
  },
  mediaCardFocused: {
    backgroundColor: 'rgba(0, 212, 255, 0.08)',
  },
  mediaCardBusyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: s(180),
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaThumb: {
    width: '100%',
    height: s(100),
  },
  mediaThumbLarge: {
    width: '100%',
    height: s(180),
  },
  mediaTitle: {
    color: '#FFF',
    fontSize: s(15),
    padding: s(8),
    fontFamily: 'SSTLight',
  },

  // Modal de preview de Splash Video
  splashModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(24),
  },
  splashModalCard: {
    width: '100%',
    maxWidth: s(760),
    borderRadius: s(16),
    overflow: 'hidden',
    backgroundColor: '#141414',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  splashModalVideoWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000',
    position: 'relative',
  },
  splashModalCloseBtn: {
    position: 'absolute',
    top: s(12),
    right: s(12),
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashModalInfo: {
    padding: s(18),
  },
  splashModalActions: {
    flexDirection: 'row',
    gap: s(10),
    marginTop: s(12),
    flexWrap: 'wrap',
  },

  // Edit Profile Screen
  editListItem: {
    marginBottom: s(24),
    paddingBottom: s(18),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  editListLabel: {
    color: '#FFF',
    fontSize: s(16),
    fontFamily: 'SSTMedium',
    //fontWeight: '500',
    marginBottom: s(12),
  },
  editInput: {
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    color: '#FFF',
    padding: s(14),
    borderRadius: s(10),
    fontSize: s(15),
    fontFamily: 'SSTLight',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  editInputWide: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    color: '#FFF',
    paddingVertical: s(16),
    paddingHorizontal: s(18),
    borderRadius: s(10),
    fontSize: s(16),
    fontFamily: 'SSTLight',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    width: '100%',
  },
  editInputMultiline: {
    height: s(140),
    textAlignVertical: 'top',
  },
  profileDetailBody: {
    width: '88%',
    maxWidth: s(1100),
  },
  profileDetailBlock: {
    width: '100%',
  },
  profilePictureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(16),
  },
  coverActionsRow: {
    flexDirection: 'row',
    gap: s(12),
  },
  coverSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    marginBottom: s(14),
  },
  coverSearchResults: {
    maxHeight: s(380),
  },
  coverSearchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(10),
  },
  coverSearchItem: {
    width: '48%',
    flexGrow: 1,
    aspectRatio: 3,
    borderRadius: s(8),
    overflow: 'hidden',
    backgroundColor: '#000',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  coverSearchThumb: {
    width: '100%',
    height: '100%',
  },
  languagePillsRow: {
    flexDirection: 'row',
    gap: s(10),
    flexWrap: 'wrap',
  },
  actionBtnStretch: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  avatarPickerThumb: {
    width: s(64),
    height: s(64),
    borderRadius: s(32),
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  avatarPickerImg: {
    width: '100%',
    height: '100%',
  },
  avatarEditOverlay: {
    position: 'absolute',
    bottom: s(0),
    left: s(0),
    right: s(0),
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    paddingVertical: s(2),
  },
  colorPickerRow: {
    flexDirection: 'row',
    gap: s(14),
  },
  colorCircle: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  colorCircleActive: {
    borderColor: '#FFF',
    transform: [{ scale: 1.15 }],
  },

  // System Screen (Image 3)
  twoColumnContainer: {
    flex: 1,
    flexDirection: 'row',
    gap: s(50),
  },
  systemLeftColumn: {
    width: s(240),
  },
  systemLeftItem: {
    paddingVertical: s(14),
    paddingHorizontal: s(16),
    borderRadius: s(8),
    marginBottom: s(6),
    borderWidth: 1,
    borderColor: 'transparent',
  },
  systemLeftItemActive: {
    //backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  systemLeftItemFocused: {
    //borderColor: '#ffffff44',
  },
  rightItemFocused: {
    //borderColor: '#FFFFFF',
    //backgroundColor: 'rgba(255, 255, 255, 0)',
    //borderWidth: 2,
    //borderRadius: 8,
  },
  systemLeftItemText: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: s(16),
    fontFamily: 'SSTLight',
  },
  systemLeftItemTextActive: {
    color: '#FFF',
    //fontWeight: '600',
    fontFamily: 'SSTMedium',
  },
  systemRightColumn: {
    flex: 1,
    paddingLeft: s(20),
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(255, 255, 255, 0.06)',
  },
  systemBannerContainer: {
    width: '100%',
    height: s(160),
    borderRadius: s(12),
    overflow: 'hidden',
    marginBottom: s(24),
    position: 'relative',
  },
  systemBannerImage: {
    width: '100%',
    height: '100%',
  },
  systemBannerTitle: {
    position: 'absolute',
    left: s(20),
    bottom: s(16),
    color: '#FFFFFF',
    fontFamily: 'SSTBadge',
    fontSize: s(22),
    letterSpacing: 1,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  rightSectionTitle: {
    color: '#FFF',
    fontSize: s(20),
    fontFamily: 'SSTBold',
    fontWeight: 'bold',
    marginBottom: s(20),
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: s(14),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  infoRowLabel: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: s(15),
    fontFamily: 'SSTLight',
  },
  infoRowValue: {
    color: '#FFF',
    fontSize: s(15),
    fontFamily: 'SSTMedium',
  },
  languageSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: s(16),
    backgroundColor: 'rgba(255, 255, 255, 0.01)',
    borderRadius: s(10),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0)',
  },
  languageSelectRowActive: {
    borderColor: '#00d5ff98',
    backgroundColor: 'rgba(0, 212, 255, 0.08)',
  },
  languageSelectText: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: s(16),
    fontFamily: 'SSTMedium',
  },
  languageSelectTextActive: {
    color: '#FFF',
    fontFamily: 'SSTBold',
  },

  // PS Button Styles
  psButtonLarge: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingVertical: s(5),
    paddingHorizontal: s(24),
    borderRadius: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  psButtonLargeFocused: {
    backgroundColor: 'rgba(255, 255, 255, 1)',
  },
  psButtonLargeText: {
    color: '#ffffffff',
    fontSize: s(16),
    fontFamily: 'SSTBold',
  },
  psButtonLargeTextFocused: {
    color: '#000000',
    fontFamily: 'SSTBold',
  },
  raInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#FFF',
    fontSize: 15,
    fontFamily: 'SSTLight',
    marginTop: 6,
  },
});