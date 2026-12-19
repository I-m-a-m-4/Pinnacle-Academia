'use client';

import { useState, useEffect } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { db } from '@/firebase';
import { useAcademy } from '@/context/academy-context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, AlertCircle, Clock } from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { mockExamPath, resolveMockExamRef } from '@/lib/mock-exam';
import { MockExamEvent } from '@/types';
import { toast } from '@/hooks/use-toast';

export default function MockExamLandingPage() {
  const { academy } = useAcademy();
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventId = params.eventId as string;
  const academyHint = searchParams.get('a') || academy?.id || null;

  const [resolvedAcademyId, setResolvedAcademyId] = useState<string | null>(null);
  const [exam, setExam] = useState<MockExamEvent | null>(null);
  const [loading, setLoading] = useState(true);
  
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [timeLeft, setTimeLeft] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);

  useEffect(() => {
    if (!eventId) return;

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    resolveMockExamRef(db, eventId, academyHint)
      .then((ref) => {
        if (cancelled) return;
        if (!ref) {
          setLoading(false);
          return;
        }
        setResolvedAcademyId(ref.parent.parent?.id || null);
        unsubscribe = onSnapshot(
          ref,
          (snapshot) => {
            if (snapshot.exists()) {
              setExam({ id: snapshot.id, ...snapshot.data() } as MockExamEvent);
            } else {
              toast({ title: 'Error', description: 'Exam not found', variant: 'destructive' });
            }
            setLoading(false);
          },
          (err) => {
            console.error('Failed to load mock exam:', err);
            setLoading(false);
          }
        );
      })
      .catch((err) => {
        console.error('Failed to resolve mock exam:', err);
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [eventId, academyHint]);

  useEffect(() => {
    if (!exam || exam.status !== 'pending') return;
    
    const interval = setInterval(() => {
      const now = new Date().getTime();
      const distance = exam.startTime - now;

      if (distance < 0) {
        setTimeLeft('Starting soon...');
        clearInterval(interval);
      } else {
        const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((distance % (1000 * 60)) / 1000);
        setTimeLeft(`${hours}h ${minutes}m ${seconds}s`);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [exam]);

  const handleStart = () => {
    if (!studentName.trim() || !studentEmail.trim()) {
      toast({ title: 'Required', description: 'Please enter your name and email.', variant: 'destructive' });
      return;
    }

    if (exam?.bannedEmails?.includes(studentEmail.trim())) {
      toast({ title: 'Access Denied', description: 'You are not permitted to take this exam.', variant: 'destructive' });
      return;
    }

    if (exam?.completedEmails?.includes(studentEmail.trim())) {
      toast({ title: 'Already Completed', description: 'You have already completed this exam and cannot retake it.', variant: 'destructive' });
      return;
    }

    if (selectedSubjects.length !== 4) {
      toast({ title: 'Subjects Required', description: 'Please select exactly 4 subjects.', variant: 'destructive' });
      return;
    }

    // Save student details to sessionStorage for the /take page
    sessionStorage.setItem(`mock_exam_${eventId}_student`, JSON.stringify({ name: studentName, email: studentEmail }));
    sessionStorage.setItem(`mock_exam_${eventId}_subjects`, JSON.stringify(selectedSubjects));
    router.push(mockExamPath(eventId, resolvedAcademyId, '/take'));
  };

  if (loading) {
    return <div className="flex justify-center py-32"><Loader2 className="h-10 w-10 animate-spin text-primary" /></div>;
  }

  if (!exam) {
    return <div className="text-center py-32 text-xl font-semibold">Exam not found or invalid link.</div>;
  }

  return (
    <div className="flex items-center justify-center min-h-[calc(100vh-64px)] p-4 bg-muted/30">
      <Card className="w-full max-w-md shadow-xl border-t-4 border-t-primary">
        <CardHeader className="text-center pb-2">
          <CardTitle className="text-2xl font-bold">{exam.title}</CardTitle>
          <CardDescription>Pinnacle Academia CBT Center</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pt-4">
          
          {exam.status === 'completed' && (
            <div className="bg-red-50 text-red-700 p-4 rounded-md flex items-center justify-center gap-2">
              <AlertCircle className="h-5 w-5" />
              <span className="font-medium">This exam has concluded.</span>
            </div>
          )}

          {exam.status === 'pending' && (
            <div className="bg-blue-50 text-blue-800 p-6 rounded-md flex flex-col items-center justify-center text-center">
              <Clock className="h-8 w-8 mb-2 opacity-80" />
              <h3 className="font-semibold text-lg mb-1">Exam starts in</h3>
              <p className="text-3xl font-bold tabular-nums tracking-tighter">{timeLeft || 'Loading...'}</p>
              <p className="text-sm mt-2 opacity-80">Please wait on this page.</p>
            </div>
          )}

          {exam.status === 'active' && (
            <>
              <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded-md text-sm text-center font-medium">
                The exam is currently active.
              </div>
              <div className="space-y-4 mt-4 text-left">
                <div className="space-y-2">
                  <Label>Full Name</Label>
                  <Input 
                    placeholder="Enter your full name" 
                    value={studentName} 
                    onChange={e => setStudentName(e.target.value)} 
                  />
                </div>
                <div className="space-y-2">
                  <Label>Email Address / Registration Number</Label>
                  <Input 
                    placeholder="e.g. student@example.com" 
                    value={studentEmail} 
                    onChange={e => setStudentEmail(e.target.value)} 
                  />
                </div>
                <div className="space-y-2 pb-4">
                  <Label>Select 4 Subjects ({selectedSubjects.length}/4)</Label>
                  <div className="grid grid-cols-2 gap-3 max-h-48 overflow-y-auto p-2 border rounded-md">
                    {exam.subjects?.map((sub) => (
                      <label key={sub.id} className="flex items-center space-x-2 cursor-pointer">
                        <input 
                          type="checkbox" 
                          value={sub.name} 
                          className="h-4 w-4 text-primary"
                          checked={selectedSubjects.includes(sub.name)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              if (selectedSubjects.length < 4) {
                                setSelectedSubjects([...selectedSubjects, sub.name]);
                              } else {
                                toast({ title: 'Limit Reached', description: 'You can only select 4 subjects.' });
                              }
                            } else {
                              setSelectedSubjects(selectedSubjects.filter(s => s !== sub.name));
                            }
                          }}
                        />
                        <span className="text-sm truncate">{sub.name}</span>
                      </label>
                    ))}
                    {(!exam.subjects || exam.subjects.length === 0) && (
                      <span className="text-sm text-muted-foreground">No subjects available</span>
                    )}
                  </div>
                </div>
                <Button className="w-full text-lg h-12" onClick={handleStart} disabled={selectedSubjects.length !== 4}>
                  Start Exam
                </Button>
                <p className="text-xs text-muted-foreground text-center">
                  By starting, you agree to strict monitoring. Do not leave the browser tab.
                </p>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
