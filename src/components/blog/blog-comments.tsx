'use client';

import * as React from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  deleteDoc,
  updateDoc,
  doc,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { formatDistanceToNow } from 'date-fns';
import {
  MessageSquare,
  Send,
  ThumbsUp,
  Trash2,
  CornerDownRight,
  Loader2,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const ADMIN_EMAILS = ['belloimam431@gmail.com', 'ibrahimakinola10@gmail.com'];

interface BlogComment {
  id: string;
  postSlug: string;
  postTitle?: string;
  parentId?: string | null;
  userId?: string | null;
  authorName: string;
  authorEmail?: string;
  isAdmin?: boolean;
  isStudent?: boolean;
  content: string;
  likes?: number;
  createdAt?: any;
}

interface BlogCommentsProps {
  postSlug: string;
  postTitle: string;
}

function getInitials(name: string): string {
  return (name || 'R')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export default function BlogComments({ postSlug, postTitle }: BlogCommentsProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [comments, setComments] = React.useState<BlogComment[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);

  const [authorName, setAuthorName] = React.useState('');
  const [authorEmail, setAuthorEmail] = React.useState('');
  const [commentText, setCommentText] = React.useState('');
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const [replyingToId, setReplyingToId] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState('');
  const [isSubmittingReply, setIsSubmittingReply] = React.useState(false);

  const [likedIds, setLikedIds] = React.useState<string[]>([]);

  const isCurrentUserAdmin = Boolean(user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));

  // Hydrate liked comment IDs and prefill logged-in user info
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const storedLikes = localStorage.getItem('pinnacle_blog_liked_comments');
        if (storedLikes) setLikedIds(JSON.parse(storedLikes));
        const savedName = localStorage.getItem('pinnacle_blog_commenter_name');
        if (savedName && !user?.displayName) setAuthorName(savedName);
      } catch {}
    }
  }, [user]);

  React.useEffect(() => {
    if (user) {
      if (user.displayName) setAuthorName(user.displayName);
      else if (user.email && !authorName) setAuthorName(user.email.split('@')[0]);
      if (user.email) setAuthorEmail(user.email);
    }
  }, [user]);

  // Real-time comments listener (no composite index needed — sorted client-side)
  React.useEffect(() => {
    if (!firestore || !postSlug) return;
    setIsLoading(true);
    const q = query(collection(firestore, 'blogComments'), where('postSlug', '==', postSlug));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: BlogComment[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BlogComment, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return tB - tA;
        });
        setComments(list);
        setIsLoading(false);
      },
      (err) => {
        console.error('Error loading blog comments:', err);
        setIsLoading(false);
      }
    );
    return () => unsub();
  }, [firestore, postSlug]);

  const submitComment = async (parentId: string | null = null) => {
    if (!firestore) return;
    const text = (parentId ? replyText : commentText).trim();
    const name = authorName.trim();

    if (name.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Name Required',
        description: 'Please enter your name (at least 2 characters) to post a comment.',
      });
      return;
    }
    if (text.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Comment Too Short',
        description: 'Please write a comment before posting.',
      });
      return;
    }

    if (parentId) setIsSubmittingReply(true);
    else setIsSubmitting(true);

    try {
      await addDoc(collection(firestore, 'blogComments'), {
        postSlug,
        postTitle,
        parentId: parentId || null,
        userId: user?.uid || null,
        authorName: name,
        authorEmail: authorEmail.trim() || '',
        isAdmin: isCurrentUserAdmin,
        isStudent: Boolean(user && !isCurrentUserAdmin),
        content: text.slice(0, 2000),
        likes: 0,
        createdAt: serverTimestamp(),
      });

      if (typeof window !== 'undefined') {
        localStorage.setItem('pinnacle_blog_commenter_name', name);
      }

      if (parentId) {
        setReplyText('');
        setReplyingToId(null);
      } else {
        setCommentText('');
      }

      toast({
        variant: 'success',
        title: parentId ? 'Reply Posted' : 'Comment Posted',
        description: 'Thank you for joining the discussion!',
      });
    } catch (err: any) {
      console.error('Failed to post comment:', err);
      toast({
        variant: 'destructive',
        title: 'Could Not Post Comment',
        description: err?.message || 'Please check your internet connection and try again.',
      });
    } finally {
      if (parentId) setIsSubmittingReply(false);
      else setIsSubmitting(false);
    }
  };

  const handleLike = async (comment: BlogComment) => {
    if (!firestore || likedIds.includes(comment.id)) return;
    const updatedLikes = [...likedIds, comment.id];
    setLikedIds(updatedLikes);
    if (typeof window !== 'undefined') {
      localStorage.setItem('pinnacle_blog_liked_comments', JSON.stringify(updatedLikes));
    }
    try {
      await updateDoc(doc(firestore, 'blogComments', comment.id), {
        likes: increment(1),
      });
    } catch (err) {
      console.warn('Could not like comment:', err);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!firestore) return;
    try {
      await deleteDoc(doc(firestore, 'blogComments', commentId));
      toast({ title: 'Comment Deleted', description: 'The comment has been removed.' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Delete Failed', description: err?.message || 'Permission denied.' });
    }
  };

  const topLevelComments = comments.filter((c) => !c.parentId);
  const getReplies = (parentId: string) =>
    comments
      .filter((c) => c.parentId === parentId)
      .sort((a, b) => {
        const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tA - tB;
      });

  return (
    <section id="comments" className="mt-20 pt-14 border-t border-slate-100">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-2xl font-black text-slate-950 tracking-tight">
              Comments & Discussion ({comments.length})
            </h3>
            <p className="text-xs text-slate-500">Ask questions, share your thoughts, or discuss with fellow students.</p>
          </div>
        </div>
      </div>

      {/* New Comment Composer */}
      <div className="rounded-3xl border border-slate-200 bg-slate-50/70 p-6 mb-10 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Your Name *</label>
            <Input
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="e.g. Adebayo Tunde"
              className="bg-white border-slate-200 rounded-xl h-11"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Email (Optional, kept private)
            </label>
            <Input
              type="email"
              value={authorEmail}
              onChange={(e) => setAuthorEmail(e.target.value)}
              placeholder="you@example.com"
              className="bg-white border-slate-200 rounded-xl h-11"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Your Comment *</label>
          <Textarea
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Share your thoughts or ask a question about this post..."
            className="bg-white border-slate-200 rounded-2xl min-h-[110px] resize-y"
            maxLength={2000}
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs text-slate-400">
            {isCurrentUserAdmin ? (
              <span className="text-orange-600 font-semibold flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Commenting as Pinnacle Team
              </span>
            ) : user ? (
              <span className="text-emerald-600 font-semibold flex items-center gap-1">
                <UserIcon className="h-3.5 w-3.5" /> Signed in as student
              </span>
            ) : (
              'Be respectful and helpful to other readers.'
            )}
          </span>
          <Button
            type="button"
            onClick={() => submitComment(null)}
            disabled={isSubmitting || !commentText.trim() || !authorName.trim()}
            className="rounded-xl bg-slate-950 hover:bg-slate-800 text-white font-bold px-6 gap-2"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Post Comment
          </Button>
        </div>
      </div>

      {/* Comments List */}
      {isLoading ? (
        <div className="py-12 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading comments...
        </div>
      ) : topLevelComments.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-12 px-6 text-center">
          <MessageSquare className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <p className="text-base font-bold text-slate-800">No comments yet</p>
          <p className="text-sm text-slate-500 mt-1">Be the first to share your thoughts or ask a question!</p>
        </div>
      ) : (
        <div className="space-y-6">
          {topLevelComments.map((comment) => {
            const replies = getReplies(comment.id);
            const canDelete = isCurrentUserAdmin || Boolean(user?.uid && comment.userId === user.uid);
            const isLiked = likedIds.includes(comment.id);

            return (
              <div key={comment.id} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-start gap-3.5">
                  <div
                    className={cn(
                      'h-10 w-10 rounded-full flex items-center justify-center text-xs font-black shrink-0',
                      comment.isAdmin
                        ? 'bg-orange-600 text-white'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    )}
                  >
                    {getInitials(comment.authorName)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-950">{comment.authorName}</span>
                      {comment.isAdmin && (
                        <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100 border-0 text-[10px] font-bold">
                          Pinnacle Team
                        </Badge>
                      )}
                      {comment.isStudent && !comment.isAdmin && (
                        <Badge variant="secondary" className="text-[10px] font-semibold">
                          Student
                        </Badge>
                      )}
                      <span className="text-xs text-slate-400">
                        {comment.createdAt?.toDate
                          ? formatDistanceToNow(comment.createdAt.toDate(), { addSuffix: true })
                          : 'Just now'}
                      </span>
                    </div>

                    <p className="mt-2 text-slate-700 text-sm sm:text-base leading-relaxed whitespace-pre-wrap">
                      {comment.content}
                    </p>

                    <div className="mt-3 flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => handleLike(comment)}
                        className={cn(
                          'flex items-center gap-1.5 text-xs font-bold transition-colors',
                          isLiked ? 'text-orange-600' : 'text-slate-400 hover:text-slate-800'
                        )}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        <span>{comment.likes || 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReplyingToId(replyingToId === comment.id ? null : comment.id)}
                        className="flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors"
                      >
                        <CornerDownRight className="h-3.5 w-3.5" />
                        Reply
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(comment.id)}
                          className="flex items-center gap-1 text-xs font-bold text-red-400 hover:text-red-600 transition-colors ml-auto"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Reply Composer */}
                {replyingToId === comment.id && (
                  <div className="ml-10 sm:ml-14 pt-2 space-y-2.5 border-l-2 border-orange-200 pl-4">
                    {!authorName.trim() && (
                      <Input
                        value={authorName}
                        onChange={(e) => setAuthorName(e.target.value)}
                        placeholder="Your Name *"
                        className="bg-slate-50 h-9 text-xs rounded-xl"
                      />
                    )}
                    <Textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`Reply to ${comment.authorName}...`}
                      className="bg-slate-50 min-h-[75px] text-sm rounded-xl"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setReplyingToId(null);
                          setReplyText('');
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSubmittingReply || !replyText.trim()}
                        onClick={() => submitComment(comment.id)}
                        className="bg-slate-900 hover:bg-slate-800 text-white rounded-lg gap-1.5"
                      >
                        {isSubmittingReply && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Post Reply
                      </Button>
                    </div>
                  </div>
                )}

                {/* Nested Replies */}
                {replies.length > 0 && (
                  <div className="ml-8 sm:ml-14 space-y-3 border-l-2 border-slate-100 pl-4 pt-1">
                    {replies.map((reply) => {
                      const canDelReply = isCurrentUserAdmin || Boolean(user?.uid && reply.userId === user.uid);
                      return (
                        <div key={reply.id} className="rounded-xl bg-slate-50/80 p-3.5 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-xs text-slate-900">{reply.authorName}</span>
                            {reply.isAdmin && (
                              <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100 border-0 text-[9px] font-bold py-0">
                                Pinnacle Team
                              </Badge>
                            )}
                            <span className="text-[11px] text-slate-400">
                              {reply.createdAt?.toDate
                                ? formatDistanceToNow(reply.createdAt.toDate(), { addSuffix: true })
                                : 'Just now'}
                            </span>
                            {canDelReply && (
                              <button
                                type="button"
                                onClick={() => handleDelete(reply.id)}
                                className="text-[11px] text-red-400 hover:text-red-600 ml-auto font-semibold"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{reply.content}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
