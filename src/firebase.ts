import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Firebase 앱 초기화
const app = initializeApp(firebaseConfig);

// Firestore 인스턴스 초기화 (설정된 데이터베이스 ID 사용 및 롱 폴링 활성화)
// 샌드박스 환경에서 연결 안정성을 위해 experimentalForceLongPolling을 활성화합니다.
export const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
}, firebaseConfig.firestoreDatabaseId);

// Firebase 인증 인스턴스 초기화
export const auth = getAuth();
