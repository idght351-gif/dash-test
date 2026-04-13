/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  BarChart, Bar, PieChart, Pie, Cell, Legend, AreaChart, Area
} from 'recharts';
import { 
  LayoutDashboard, 
  TrendingUp, 
  ShoppingBag, 
  CreditCard, 
  Calendar, 
  Search, 
  Filter, 
  Download, 
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  Package,
  Wallet,
  Moon,
  Sun,
  Database
} from 'lucide-react';
import Papa from 'papaparse';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from "@google/genai";

// Firebase 관련 임포트
import { 
  collection, 
  onSnapshot, 
  query, 
  addDoc, 
  getDocs, 
  writeBatch, 
  doc,
  getDocFromServer,
  updateDoc,
  deleteDoc
} from 'firebase/firestore';
import { signInAnonymously, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut, User } from 'firebase/auth';
import { db, auth } from './firebase';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Types
interface Transaction {
  id?: string;
  주문번호: string;
  상품명: string;
  '가격(원)': number;
  날짜: string;
  결제방식: string;
}

// Firestore 에러 처리를 위한 인터페이스
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

const COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f59e0b', '#10b981', '#06b6d4'];

const formatCurrency = (value: number) => {
  if (value >= 10000000) {
    return `${(value / 10000).toLocaleString()}만원`;
  }
  return `${value.toLocaleString()}원`;
};

export default function App() {
  const [data, setData] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [dateRange, setDateRange] = useState('all'); // 'all', 'today', 'week', 'month'
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 1000000]);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  
  const [aiInsight, setAiInsight] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isEditing, setIsEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<Transaction>>({});
  const [isAdding, setIsAdding] = useState(false);
  const [salesGoal, setSalesGoal] = useState(50000000); // 기본 목표 5천만원
  const [isGoalEditing, setIsGoalEditing] = useState(false);
  
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'ai', content: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return document.documentElement.classList.contains('dark') || 
             window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  // Dark Mode Effect
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // 1단계: Firebase 인증 및 Firestore 연결 테스트
  useEffect(() => {
    const initAuth = async () => {
      try {
        // 일부 프로젝트에서 익명 로그인이 비활성화되어 있을 수 있으므로 
        // 명시적인 signInAnonymously 호출 대신 상태 변경만 감지하거나 
        // 필요한 경우에만 호출하도록 변경합니다.
        // 현재는 연결 테스트만 진행합니다.
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        // 연결 테스트 실패는 무시할 수 있습니다 (권한 문제 등)
        console.log("Firestore 연결 테스트 (선택 사항):", error);
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setIsAuthReady(true);
    });

    initAuth();
    return () => unsubscribe();
  }, []);

  // 2단계: 데이터 시딩 (Firestore가 비어있을 경우 CSV 데이터를 업로드)
  useEffect(() => {
    if (!isAuthReady) return;

    const seedData = async () => {
      try {
        const salesRef = collection(db, 'sales_data');
        const snapshot = await getDocs(salesRef);
        
        // 데이터가 이미 있으면 시딩 건너뜀
        if (!snapshot.empty) return;

        setIsSeeding(true);
        console.log("데이터 시딩 시작...");

        // CSV 파일 읽기
        const response = await fetch('/src/data.csv');
        const csvText = await response.text();
        
        Papa.parse(csvText, {
          header: true,
          dynamicTyping: true,
          skipEmptyLines: true,
          complete: async (results) => {
            const csvData = results.data as any[];
            const batch = writeBatch(db);
            
            csvData.forEach((item) => {
              const newDocRef = doc(salesRef);
              batch.set(newDocRef, {
                orderNumber: String(item['주문번호']),
                productName: String(item['상품명']),
                price: Number(item['가격(원)']),
                date: String(item['날짜']),
                paymentMethod: String(item['결제방식'])
              });
            });

            await batch.commit();
            console.log("데이터 시딩 완료!");
            setIsSeeding(false);
          }
        });
      } catch (error) {
        console.error("데이터 시딩 오류:", error);
        setIsSeeding(false);
      }
    };

    seedData();
  }, [isAuthReady]);

  // 3단계: Firestore에서 실시간 데이터 구독
  useEffect(() => {
    if (!isAuthReady) return;

    const salesRef = collection(db, 'sales_data');
    const q = query(salesRef);

    // Firestore 에러 처리 함수
    const handleFirestoreError = (error: any, operationType: OperationType, path: string | null) => {
      const errInfo: FirestoreErrorInfo = {
        error: error instanceof Error ? error.message : String(error),
        authInfo: {
          userId: auth.currentUser?.uid,
          email: auth.currentUser?.email,
        },
        operationType,
        path
      };
      console.error('Firestore 오류: ', JSON.stringify(errInfo));
    };

    // 실시간 리스너 설정
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const salesData = snapshot.docs.map(doc => {
        const d = doc.data();
        return {
          id: doc.id,
          주문번호: d.orderNumber,
          상품명: d.productName,
          '가격(원)': d.price,
          날짜: d.date,
          결제방식: d.paymentMethod
        } as Transaction;
      });
      
      setData(salesData);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'sales_data');
      setLoading(false);
    });

    return () => unsubscribe();
  }, [isAuthReady]);

  // Process Data for Charts
  const stats = useMemo(() => {
    if (data.length === 0) return null;

    const totalSales = data.reduce((sum, item) => sum + (item['가격(원)'] || 0), 0);
    const totalOrders = new Set(data.map(item => item.주문번호)).size;
    const avgOrderValue = totalSales / totalOrders;
    const uniqueProducts = new Set(data.map(item => item.상품명)).size;

    // Sales by Date
    const salesByDateMap: Record<string, number> = {};
    data.forEach(item => {
      const date = item.날짜.split(' ')[0];
      salesByDateMap[date] = (salesByDateMap[date] || 0) + item['가격(원)'];
    });
    const salesByDate = Object.entries(salesByDateMap)
      .map(([name, value]) => ({ name, value, isForecast: false }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Sales by Product
    const salesByProductMap: Record<string, number> = {};
    data.forEach(item => {
      salesByProductMap[item.상품명] = (salesByProductMap[item.상품명] || 0) + item['가격(원)'];
    });
    const salesByProduct = Object.entries(salesByProductMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 7);

    // 결제 방식별 평균 결제 금액 및 비중 계산
    const paymentAvgMap: Record<string, { total: number, count: number }> = {};
    data.forEach(item => {
      if (!paymentAvgMap[item.결제방식]) paymentAvgMap[item.결제방식] = { total: 0, count: 0 };
      paymentAvgMap[item.결제방식].total += item['가격(원)'];
      paymentAvgMap[item.결제방식].count += 1;
    });
    
    const avgSalesByPayment = Object.entries(paymentAvgMap).map(([name, val]) => ({
      name,
      value: Math.round(val.total / val.count)
    })).sort((a, b) => b.value - a.value);

    const paymentMethods = Object.entries(paymentAvgMap).map(([name, val]) => ({
      name,
      value: val.count
    }));

    // 요일별 매출 비중 (시간 vs 매출 상관성)
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const salesByDayMap: Record<string, number> = { '월': 0, '화': 0, '수': 0, '목': 0, '금': 0, '토': 0, '일': 0 };
    data.forEach(item => {
      const dayIndex = new Date(item.날짜).getDay();
      const dayName = dayNames[dayIndex];
      salesByDayMap[dayName] = (salesByDayMap[dayName] || 0) + item['가격(원)'];
    });
    const salesByDay = dayNames.map(name => ({ name, value: salesByDayMap[name] }));

    // 매출 예측 (단순 선형 추세 기반)
    const forecastData = [...salesByDate];
    if (forecastData.length >= 2) {
      const last = forecastData[forecastData.length - 1];
      const secondLast = forecastData[forecastData.length - 2];
      const trend = last.value - secondLast.value;
      
      // 향후 3일 예측
      for (let i = 1; i <= 3; i++) {
        const nextDate = new Date(last.name);
        nextDate.setDate(nextDate.getDate() + i);
        forecastData.push({
          name: nextDate.toISOString().split('T')[0],
          value: Math.max(0, last.value + (trend * i)),
          isForecast: true
        });
      }
    }

    return {
      totalSales,
      totalOrders,
      avgOrderValue,
      uniqueProducts,
      salesByDate,
      salesByProduct,
      paymentMethods,
      avgSalesByPayment,
      salesByDay,
      forecastData
    };
  }, [data]);

  // 필터링된 데이터 (테이블용)
  const filteredData = useMemo(() => {
    return data.filter(item => {
      // 검색어 필터
      const matchesSearch = item.상품명.toLowerCase().includes(searchTerm.toLowerCase()) || 
                           item.주문번호.toLowerCase().includes(searchTerm.toLowerCase());
      
      // 결제 방식 필터
      const matchesPayment = paymentFilter === 'all' || item.결제방식 === paymentFilter;
      
      // 가격대 필터
      const price = item['가격(원)'];
      const matchesPrice = price >= priceRange[0] && price <= priceRange[1];

      // 날짜 범위 필터
      let matchesDate = true;
      if (dateRange !== 'all') {
        const itemDate = new Date(item.날짜);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        if (dateRange === 'today') {
          matchesDate = itemDate >= today;
        } else if (dateRange === 'week') {
          const weekAgo = new Date(today);
          weekAgo.setDate(today.getDate() - 7);
          matchesDate = itemDate >= weekAgo;
        } else if (dateRange === 'month') {
          const monthAgo = new Date(today);
          monthAgo.setMonth(today.getMonth() - 1);
          matchesDate = itemDate >= monthAgo;
        }
      }

      return matchesSearch && matchesPayment && matchesPrice && matchesDate;
    });
  }, [data, searchTerm, paymentFilter, priceRange, dateRange]);

  // 페이지네이션 데이터
  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredData.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredData, currentPage]);

  const totalPages = Math.ceil(filteredData.length / itemsPerPage);

  // 필터 변경 시 페이지 초기화
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, paymentFilter, priceRange, dateRange]);

  // AI Analysis with Gemini
  const generateInsight = async () => {
    if (!stats) return;
    setIsAnalyzing(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `
        Analyze the following sales data summary and provide 3 key insights or business recommendations in Korean.
        Data Summary:
        - Total Sales: ${stats.totalSales.toLocaleString()} KRW
        - Total Orders: ${stats.totalOrders}
        - Average Order Value: ${stats.avgOrderValue.toLocaleString()} KRW
        - Top Product: ${stats.salesByProduct[0].name}
        - Most Used Payment Method: ${stats.paymentMethods.sort((a,b) => b.value - a.value)[0].name}
        
        Format the response as a clean bulleted list.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: prompt,
      });

      setAiInsight(response.text);
    } catch (error) {
      console.error("AI Insight Error:", error);
      setAiInsight("AI 분석을 가져오는 중 오류가 발생했습니다.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login Error:", error);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout Error:", error);
    }
  };

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editForm.상품명 || !editForm['가격(원)']) return;

    try {
      const salesRef = collection(db, 'sales_data');
      await addDoc(salesRef, {
        orderNumber: `ORD-${Date.now()}`,
        productName: editForm.상품명,
        price: Number(editForm['가격(원)']),
        date: new Date().toISOString().split('T')[0],
        paymentMethod: editForm.결제방식 || '신용카드',
        authorUid: user.uid
      });
      setIsAdding(false);
      setEditForm({});
    } catch (error) {
      console.error("Add Error:", error);
    }
  };

  const handleUpdateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditing || !editForm.상품명) return;

    try {
      const docRef = doc(db, 'sales_data', isEditing);
      await updateDoc(docRef, {
        productName: editForm.상품명,
        price: Number(editForm['가격(원)']),
        paymentMethod: editForm.결제방식
      });
      setIsEditing(null);
      setEditForm({});
    } catch (error) {
      console.error("Update Error:", error);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("정말 삭제하시겠습니까?")) return;
    try {
      await deleteDoc(doc(db, 'sales_data', id));
    } catch (error) {
      console.error("Delete Error:", error);
    }
  };

  const handleExportCSV = () => {
    if (!filteredData.length) return;
    const csv = Papa.unparse(filteredData.map(item => ({
      '주문번호': item.주문번호,
      '상품명': item.상품명,
      '가격(원)': item['가격(원)'],
      '날짜': item.날짜,
      '결제방식': item.결제방식
    })));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `sales_report_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = async () => {
    const element = document.getElementById('dashboard-content');
    if (!element) return;
    
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: isDarkMode ? '#020617' : '#f8fafc'
    });
    
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const imgProps = pdf.getImageProperties(imgData);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    
    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    pdf.save(`dashboard_report_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !stats) return;

    const userMsg = chatInput;
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setIsChatLoading(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `
        You are a business data analyst. Answer the user's question based on the provided sales data summary.
        Data Summary:
        - Total Sales: ${stats.totalSales.toLocaleString()} KRW
        - Total Orders: ${stats.totalOrders}
        - Avg Order Value: ${stats.avgOrderValue.toLocaleString()} KRW
        - Top Product: ${stats.salesByProduct[0].name}
        
        Recent Messages:
        ${chatMessages.slice(-3).map(m => `${m.role}: ${m.content}`).join('\n')}
        
        User Question: ${userMsg}
        
        Answer in Korean, concisely and professionally.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: prompt,
      });

      setChatMessages(prev => [...prev, { role: 'ai', content: response.text }]);
    } catch (error) {
      console.error("Chat Error:", error);
      setChatMessages(prev => [...prev, { role: 'ai', content: "죄송합니다. 답변을 생성하는 중 오류가 발생했습니다." }]);
    } finally {
      setIsChatLoading(false);
    }
  };
  if (loading || isSeeding) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-600 dark:text-slate-400 font-medium">
            {isSeeding ? '데이터를 Firestore에 시딩하는 중...' : '데이터를 불러오는 중...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/50 dark:bg-slate-950 p-4 md:p-8 font-sans text-slate-900 dark:text-slate-100 transition-colors duration-300">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <LayoutDashboard className="w-8 h-8 text-indigo-600 dark:text-indigo-400" />
              인사이트스트림 대시보드
            </h1>
            <p className="text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
              <Database className="w-4 h-4" />
              Firestore 실시간 데이터 분석
            </p>
          </div>
          
          {/* 매출 목표 프로그레스 */}
          <div className="flex-1 max-w-xs mx-4 hidden lg:block">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">매출 목표 달성률</span>
              <div className="flex items-center gap-1">
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  {Math.round(((stats?.totalSales || 0) / salesGoal) * 100)}%
                </span>
                <button onClick={() => setIsGoalEditing(true)} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded">
                  <TrendingUp className="w-3 h-3 text-slate-400" />
                </button>
              </div>
            </div>
            <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, ((stats?.totalSales || 0) / salesGoal) * 100)}%` }}
                className="h-full bg-indigo-600 dark:bg-indigo-500"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            {user && !user.isAnonymous ? (
              <div className="flex items-center gap-3 bg-slate-100 dark:bg-slate-800 p-1 pr-3 rounded-full">
                {user.photoURL && <img src={user.photoURL} alt="profile" className="w-8 h-8 rounded-full" referrerPolicy="no-referrer" />}
                <span className="text-sm font-medium dark:text-slate-200">{user.displayName}</span>
                <button onClick={handleLogout} className="text-xs text-slate-500 hover:text-rose-500 transition-colors">로그아웃</button>
              </div>
            ) : (
              <button 
                onClick={handleGoogleLogin}
                className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all shadow-sm text-sm font-medium"
              >
                <CreditCard className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                Google 로그인
              </button>
            )}
            <button 
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all shadow-sm"
              title={isDarkMode ? "라이트 모드로 전환" : "다크 모드로 전환"}
            >
              {isDarkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-slate-600" />}
            </button>
            <button 
              onClick={generateInsight}
              disabled={isAnalyzing}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white rounded-lg transition-all shadow-sm disabled:opacity-50"
            >
              <Sparkles className={`w-4 h-4 ${isAnalyzing ? 'animate-pulse' : ''}`} />
              {isAnalyzing ? '분석 중...' : 'AI 인사이트 생성'}
            </button>
            <button 
              onClick={handleExportPDF}
              className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all shadow-sm"
              title="PDF로 내보내기"
            >
              <Download className="w-5 h-5 text-slate-600 dark:text-slate-400" />
            </button>
          </div>
        </header>

        <div id="dashboard-content" className="space-y-8">
          {/* AI Insight Section */}
        <AnimatePresence>
          {aiInsight && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="bg-indigo-50 dark:bg-indigo-950/30 border-indigo-100 dark:border-indigo-900/50 overflow-hidden relative">
                <div className="absolute top-0 right-0 p-4 opacity-10">
                  <Sparkles className="w-24 h-24 text-indigo-600 dark:text-indigo-400" />
                </div>
                <CardHeader className="pb-2">
                  <CardTitle className="text-indigo-900 dark:text-indigo-100 flex items-center gap-2 text-lg">
                    <Sparkles className="w-5 h-5" />
                    AI 비즈니스 인사이트
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-indigo-800 dark:text-indigo-200 whitespace-pre-line leading-relaxed">
                    {aiInsight}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard 
            title="총 매출" 
            value={formatCurrency(stats?.totalSales || 0)} 
            icon={<TrendingUp className="w-5 h-5 text-emerald-600" />}
            trend="+12.5%"
            trendUp={true}
            color="emerald"
          />
          <KpiCard 
            title="총 주문 수" 
            value={`${stats?.totalOrders.toLocaleString()}건`} 
            icon={<ShoppingBag className="w-5 h-5 text-indigo-600" />}
            trend="+5.2%"
            trendUp={true}
            color="indigo"
          />
          <KpiCard 
            title="평균 주문 금액" 
            value={formatCurrency(Math.round(stats?.avgOrderValue || 0))} 
            icon={<Wallet className="w-5 h-5 text-amber-600" />}
            trend="-2.1%"
            trendUp={false}
            color="amber"
          />
          <KpiCard 
            title="판매 상품 종류" 
            value={`${stats?.uniqueProducts}종`} 
            icon={<Package className="w-5 h-5 text-rose-600" />}
            trend="신규"
            trendUp={true}
            color="rose"
          />
        </div>

        {/* Main Content Tabs */}
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1">
            <TabsTrigger value="overview" className="data-[state=active]:bg-slate-100 dark:data-[state=active]:bg-slate-800 dark:text-slate-400 dark:data-[state=active]:text-white">종합 현황</TabsTrigger>
            <TabsTrigger value="products" className="data-[state=active]:bg-slate-100 dark:data-[state=active]:bg-slate-800 dark:text-slate-400 dark:data-[state=active]:text-white">상품 분석</TabsTrigger>
            <TabsTrigger value="correlation" className="data-[state=active]:bg-slate-100 dark:data-[state=active]:bg-slate-800 dark:text-slate-400 dark:data-[state=active]:text-white">상관 분석</TabsTrigger>
            <TabsTrigger value="transactions" className="data-[state=active]:bg-slate-100 dark:data-[state=active]:bg-slate-800 dark:text-slate-400 dark:data-[state=active]:text-white">거래 내역</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Sales Trend */}
              <Card className="lg:col-span-2 dark:bg-slate-900 dark:border-slate-800">
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-lg font-semibold dark:text-white">매출 트렌드 및 예측</CardTitle>
                    <CardDescription className="dark:text-slate-400">일별 매출 추이 및 향후 3일 예측</CardDescription>
                  </div>
                  <Badge variant="outline" className="text-indigo-600 border-indigo-200 bg-indigo-50 dark:bg-indigo-900/30 dark:border-indigo-800">AI 예측 포함</Badge>
                </CardHeader>
                <CardContent className="h-[350px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={stats?.forecastData}>
                      <defs>
                        <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366f1" stopOpacity={0.1}/>
                          <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDarkMode ? "#1e293b" : "#f1f5f9"} />
                      <XAxis 
                        dataKey="date" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: isDarkMode ? '#94a3b8' : '#64748b' }}
                        dy={10}
                      />
                      <YAxis 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: isDarkMode ? '#94a3b8' : '#64748b' }}
                        tickFormatter={(val) => `${val/10000}만`}
                      />
                      <Tooltip 
                        contentStyle={{ 
                          backgroundColor: isDarkMode ? '#0f172a' : '#fff', 
                          borderRadius: '8px', 
                          border: isDarkMode ? '1px solid #1e293b' : '1px solid #e2e8f0', 
                          boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                          color: isDarkMode ? '#f8fafc' : '#0f172a'
                        }}
                        itemStyle={{ color: isDarkMode ? '#f8fafc' : '#0f172a' }}
                        formatter={(val: number) => [formatCurrency(val), '매출']}
                      />
                      <Area type="monotone" dataKey="sales" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#colorSales)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              {/* Payment Methods */}
              <Card className="dark:bg-slate-900 dark:border-slate-800">
                <CardHeader>
                  <CardTitle className="text-lg font-semibold dark:text-white">결제 방식 비중</CardTitle>
                  <CardDescription className="dark:text-slate-400">주요 결제 수단별 분포</CardDescription>
                </CardHeader>
                <CardContent className="h-[350px] flex flex-col items-center justify-center">
                  <ResponsiveContainer width="100%" height="80%">
                    <PieChart>
                      <Pie
                        data={stats?.paymentMethods}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {stats?.paymentMethods.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip 
                        contentStyle={{ 
                          backgroundColor: isDarkMode ? '#0f172a' : '#fff', 
                          borderRadius: '8px', 
                          border: isDarkMode ? '1px solid #1e293b' : '1px solid #e2e8f0'
                        }}
                      />
                      <Legend 
                        verticalAlign="bottom" 
                        height={36}
                        formatter={(value) => <span className="dark:text-slate-300 text-sm">{value}</span>}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="products" className="space-y-6">
            <Card className="dark:bg-slate-900 dark:border-slate-800">
              <CardHeader>
                <CardTitle className="text-lg font-semibold dark:text-white">인기 상품 Top 7</CardTitle>
                <CardDescription className="dark:text-slate-400">매출액 기준 상위 상품 현황</CardDescription>
              </CardHeader>
              <CardContent className="h-[450px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats?.salesByProduct} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={isDarkMode ? "#1e293b" : "#f1f5f9"} />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 12, fill: isDarkMode ? '#f8fafc' : '#1e293b', fontWeight: 500 }}
                      width={180}
                    />
                    <Tooltip 
                      cursor={{ fill: isDarkMode ? '#1e293b' : '#f8fafc' }}
                      contentStyle={{ 
                        backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                        borderRadius: '8px', 
                        border: 'none', 
                        boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                        color: isDarkMode ? '#f8fafc' : '#0f172a'
                      }}
                      itemStyle={{ color: isDarkMode ? '#f8fafc' : '#0f172a' }}
                      formatter={(val: number) => [formatCurrency(val), '매출']}
                    />
                    <Bar dataKey="value" fill="#6366f1" radius={[0, 4, 4, 0]} barSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="correlation" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 결제 수단별 평균가 분석 */}
              <Card className="dark:bg-slate-900 dark:border-slate-800">
                <CardHeader>
                  <CardTitle className="text-lg font-semibold dark:text-white">결제 수단별 평균 결제액</CardTitle>
                  <CardDescription className="dark:text-slate-400">결제 수단과 구매력(Spending Power)의 상관관계</CardDescription>
                </CardHeader>
                <CardContent className="h-[350px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats?.avgSalesByPayment}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDarkMode ? "#1e293b" : "#f1f5f9"} />
                      <XAxis 
                        dataKey="name" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: isDarkMode ? '#94a3b8' : '#64748b' }}
                      />
                      <YAxis hide />
                      <Tooltip 
                        cursor={{ fill: isDarkMode ? '#1e293b' : '#f8fafc' }}
                        contentStyle={{ 
                          backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                          borderRadius: '8px',
                          border: 'none',
                          color: isDarkMode ? '#f8fafc' : '#0f172a'
                        }}
                        formatter={(val: number) => [formatCurrency(val), '평균 결제액']}
                      />
                      <Bar dataKey="value" fill="#8b5cf6" radius={[4, 4, 0, 0]} barSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              {/* 요일별 매출 분석 */}
              <Card className="dark:bg-slate-900 dark:border-slate-800">
                <CardHeader>
                  <CardTitle className="text-lg font-semibold dark:text-white">요일별 매출 분포</CardTitle>
                  <CardDescription className="dark:text-slate-400">요일(시간)과 매출 발생의 상관관계</CardDescription>
                </CardHeader>
                <CardContent className="h-[350px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats?.salesByDay}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDarkMode ? "#1e293b" : "#f1f5f9"} />
                      <XAxis 
                        dataKey="name" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: isDarkMode ? '#94a3b8' : '#64748b' }}
                      />
                      <YAxis hide />
                      <Tooltip 
                        cursor={{ fill: isDarkMode ? '#1e293b' : '#f8fafc' }}
                        contentStyle={{ 
                          backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                          borderRadius: '8px',
                          border: 'none',
                          color: isDarkMode ? '#f8fafc' : '#0f172a'
                        }}
                        formatter={(val: number) => [formatCurrency(val), '총 매출']}
                      />
                      <Bar dataKey="value" fill="#ec4899" radius={[4, 4, 0, 0]} barSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
            
            <Card className="bg-slate-50 dark:bg-slate-800/30 border-dashed border-2 border-slate-200 dark:border-slate-700">
              <CardContent className="p-6 flex items-center gap-4">
                <div className="p-3 bg-white dark:bg-slate-900 rounded-full shadow-sm">
                  <Sparkles className="w-6 h-6 text-amber-500" />
                </div>
                <div>
                  <h4 className="font-semibold dark:text-white">상관 분석 팁</h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    결제 수단별 평균 결제액이 높을수록 해당 결제 수단을 사용하는 고객층의 구매력이 높음을 의미합니다. 
                    요일별 매출 분포를 통해 마케팅 캠페인을 집중할 최적의 타이밍을 결정할 수 있습니다.
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="transactions" className="space-y-4">
            <div className="flex flex-col gap-4 bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold dark:text-white">거래 필터링 및 관리</h3>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={handleExportCSV}
                    className="flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all text-sm font-medium dark:text-slate-300"
                  >
                    <Download className="w-4 h-4" />
                    CSV 내보내기
                  </button>
                  {user && (
                    <button 
                      onClick={() => setIsAdding(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-all text-sm font-medium"
                    >
                      <Package className="w-4 h-4" />
                      새 거래 추가
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 검색 */}
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <Input 
                    placeholder="상품명 또는 주문번호 검색..." 
                    className="pl-10 border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white focus:ring-indigo-500"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>

                {/* 기간 필터 */}
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <Select value={dateRange} onValueChange={setDateRange}>
                    <SelectTrigger className="w-full border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white">
                      <SelectValue placeholder="기간 선택" />
                    </SelectTrigger>
                    <SelectContent className="dark:bg-slate-900 dark:border-slate-800 dark:text-white">
                      <SelectItem value="all">전체 기간</SelectItem>
                      <SelectItem value="today">오늘</SelectItem>
                      <SelectItem value="week">최근 1주일</SelectItem>
                      <SelectItem value="month">최근 1개월</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 결제 방식 필터 */}
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                    <SelectTrigger className="w-full border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white">
                      <SelectValue placeholder="결제 방식" />
                    </SelectTrigger>
                    <SelectContent className="dark:bg-slate-900 dark:border-slate-800 dark:text-white">
                      <SelectItem value="all">모든 결제 방식</SelectItem>
                      <SelectItem value="신용카드">신용카드</SelectItem>
                      <SelectItem value="체크카드">체크카드</SelectItem>
                      <SelectItem value="전자지갑">전자지갑</SelectItem>
                      <SelectItem value="현금">현금</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 가격대 필터 */}
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <div className="flex items-center gap-1 w-full">
                    <Input 
                      type="number" 
                      placeholder="최소" 
                      className="h-9 text-xs border-slate-200 dark:border-slate-800 dark:bg-slate-950"
                      value={priceRange[0]}
                      onChange={(e) => setPriceRange([Number(e.target.value), priceRange[1]])}
                    />
                    <span className="text-slate-400">~</span>
                    <Input 
                      type="number" 
                      placeholder="최대" 
                      className="h-9 text-xs border-slate-200 dark:border-slate-800 dark:bg-slate-950"
                      value={priceRange[1]}
                      onChange={(e) => setPriceRange([priceRange[0], Number(e.target.value)])}
                    />
                  </div>
                </div>
              </div>
            </div>

            <Card className="overflow-hidden dark:bg-slate-900 dark:border-slate-800">
              <Table>
                <TableHeader className="bg-slate-50 dark:bg-slate-800/50">
                  <TableRow className="dark:border-slate-800">
                    <TableHead className="font-semibold dark:text-slate-200">주문번호</TableHead>
                    <TableHead className="font-semibold dark:text-slate-200">상품명</TableHead>
                    <TableHead className="font-semibold text-right dark:text-slate-200">가격</TableHead>
                    <TableHead className="font-semibold dark:text-slate-200">날짜</TableHead>
                    <TableHead className="font-semibold dark:text-slate-200">결제방식</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedData.map((item, idx) => (
                    <TableRow key={item.id || idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors dark:border-slate-800">
                      <TableCell className="font-mono text-xs text-slate-500 dark:text-slate-400">{item.주문번호}</TableCell>
                      <TableCell className="font-medium dark:text-slate-200">{item.상품명}</TableCell>
                      <TableCell className="text-right font-semibold dark:text-slate-200">{formatCurrency(item['가격(원)'])}</TableCell>
                      <TableCell className="text-slate-500 dark:text-slate-400 text-sm">{item.날짜.split(' ')[0]}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-normal bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700">
                          {item.결제방식}
                        </Badge>
                      </TableCell>
                      {user && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <button 
                              onClick={() => {
                                setIsEditing(item.id!);
                                setEditForm(item);
                              }}
                              className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded text-slate-500"
                            >
                              <TrendingUp className="w-4 h-4" />
                            </button>
                            <button 
                              onClick={() => handleDeleteTransaction(item.id!)}
                              className="p-1 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded text-rose-500"
                            >
                              <ShoppingBag className="w-4 h-4" />
                            </button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              
              {/* 페이지네이션 컨트롤 */}
              <div className="p-4 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  총 {filteredData.length}건 중 {(currentPage-1)*itemsPerPage + 1}-{Math.min(currentPage*itemsPerPage, filteredData.length)}건 표시
                </p>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1 text-sm border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    이전
                  </button>
                  <span className="text-sm font-medium dark:text-slate-300">{currentPage} / {totalPages || 1}</span>
                  <button 
                    onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="px-3 py-1 text-sm border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    다음
                  </button>
                </div>
              </div>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
      {/* Goal Setting Modal */}
      <AnimatePresence>
        {isGoalEditing && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-xl font-bold dark:text-white">매출 목표 설정</h3>
              </div>
              <div className="p-6 space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium dark:text-slate-300">목표 금액 (원)</label>
                  <Input 
                    type="number"
                    value={salesGoal}
                    onChange={(e) => setSalesGoal(Number(e.target.value))}
                    className="dark:bg-slate-950 dark:border-slate-800"
                  />
                </div>
                <button 
                  onClick={() => setIsGoalEditing(false)}
                  className="w-full px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-all font-medium"
                >
                  확인
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add/Edit Transaction Modal */}
      <AnimatePresence>
        {(isAdding || isEditing) && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-xl font-bold dark:text-white">{isAdding ? '새 거래 추가' : '거래 정보 수정'}</h3>
              </div>
              <form onSubmit={isAdding ? handleAddTransaction : handleUpdateTransaction} className="p-6 space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium dark:text-slate-300">상품명</label>
                  <Input 
                    required
                    value={editForm.상품명 || ''}
                    onChange={(e) => setEditForm({...editForm, 상품명: e.target.value})}
                    placeholder="상품명을 입력하세요"
                    className="dark:bg-slate-950 dark:border-slate-800"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium dark:text-slate-300">가격 (원)</label>
                  <Input 
                    required
                    type="number"
                    value={editForm['가격(원)'] || ''}
                    onChange={(e) => setEditForm({...editForm, '가격(원)': Number(e.target.value)})}
                    placeholder="가격을 입력하세요"
                    className="dark:bg-slate-950 dark:border-slate-800"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium dark:text-slate-300">결제 방식</label>
                  <Select 
                    value={editForm.결제방식 || '신용카드'} 
                    onValueChange={(val) => setEditForm({...editForm, 결제방식: val})}
                  >
                    <SelectTrigger className="dark:bg-slate-950 dark:border-slate-800">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="dark:bg-slate-900 dark:border-slate-800">
                      <SelectItem value="신용카드">신용카드</SelectItem>
                      <SelectItem value="체크카드">체크카드</SelectItem>
                      <SelectItem value="전자지갑">전자지갑</SelectItem>
                      <SelectItem value="현금">현금</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex gap-3 pt-4">
                  <button 
                    type="button"
                    onClick={() => {
                      setIsAdding(false);
                      setIsEditing(null);
                      setEditForm({});
                    }}
                    className="flex-1 px-4 py-2 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all font-medium dark:text-slate-300"
                  >
                    취소
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-all font-medium"
                  >
                    저장
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* AI Chat Floating Button & Window */}
      <div className="fixed bottom-6 right-6 z-50">
        <AnimatePresence>
          {isChatOpen && (
            <motion.div 
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="mb-4 w-80 md:w-96 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="p-4 bg-indigo-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5" />
                  <span className="font-semibold">AI 데이터 어시스턴트</span>
                </div>
                <button onClick={() => setIsChatOpen(false)} className="hover:bg-indigo-700 p-1 rounded">
                  <ArrowDownRight className="w-5 h-5" />
                </button>
              </div>
              
              <div className="h-96 overflow-y-auto p-4 space-y-4 bg-slate-50 dark:bg-slate-950">
                {chatMessages.length === 0 && (
                  <div className="text-center text-slate-500 dark:text-slate-400 mt-10">
                    <p>데이터에 대해 궁금한 점을 물어보세요!</p>
                    <p className="text-xs mt-2">예: "가장 많이 팔린 상품은?", "이번 달 매출 요약해줘"</p>
                  </div>
                )}
                {chatMessages.map((msg, i) => (
                  <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] p-3 rounded-2xl text-sm ${
                      msg.role === 'user' 
                        ? 'bg-indigo-600 text-white rounded-tr-none' 
                        : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-tl-none'
                    }`}>
                      {msg.content}
                    </div>
                  </div>
                ))}
                {isChatLoading && (
                  <div className="flex justify-start">
                    <div className="bg-white dark:bg-slate-800 p-3 rounded-2xl rounded-tl-none border border-slate-200 dark:border-slate-700">
                      <div className="flex gap-1">
                        <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"></div>
                        <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:0.2s]"></div>
                        <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:0.4s]"></div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              
              <form onSubmit={handleChatSubmit} className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <Input 
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="질문을 입력하세요..."
                  className="flex-1 border-slate-200 dark:border-slate-800 dark:bg-slate-950"
                  disabled={isChatLoading}
                />
                <button 
                  type="submit"
                  disabled={isChatLoading || !chatInput.trim()}
                  className="bg-indigo-600 text-white p-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                >
                  <TrendingUp className="w-5 h-5 rotate-90" />
                </button>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
        
        <button 
          onClick={() => setIsChatOpen(!isChatOpen)}
          className="w-14 h-14 bg-indigo-600 text-white rounded-full shadow-lg hover:bg-indigo-700 flex items-center justify-center transition-all hover:scale-110 active:scale-95"
        >
          {isChatOpen ? <ArrowDownRight className="w-6 h-6 rotate-45" /> : <Sparkles className="w-6 h-6" />}
        </button>
      </div>
    </div>
  );
}

function KpiCard({ title, value, icon, trend, trendUp, color }: { 
  title: string; 
  value: string; 
  icon: React.ReactNode; 
  trend: string; 
  trendUp: boolean;
  color: string;
}) {
  return (
    <Card className="border-none shadow-sm hover:shadow-md transition-all duration-300 dark:bg-slate-900 dark:border-slate-800">
      <CardContent className="p-6">
        <div className="flex items-center justify-between mb-4">
          <div className={`p-2 rounded-lg bg-${color}-50 dark:bg-${color}-950/30`}>
            {icon}
          </div>
          <div className={`flex items-center gap-1 text-xs font-medium ${trendUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {trendUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {trend}
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{title}</p>
          <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{value}</h3>
        </div>
      </CardContent>
    </Card>
  );
}
