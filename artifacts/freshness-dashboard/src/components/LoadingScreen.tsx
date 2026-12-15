import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

const PHASES = [
  'Crawling the content sitemap',
  'Scoring freshness & decay',
  'Reading search & keyword signals',
  'Predicting AI citation potential',
  'Ranking your rework worklist',
];

const NODE_COUNT = 7;

export function LoadingScreen() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setPhase((p) => (p + 1) % PHASES.length);
    }, 1400);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center overflow-hidden px-6">
      {/* Radar / freshness scanner */}
      <div className="relative w-64 h-64 flex items-center justify-center">
        {/* Soft glow behind the radar */}
        <div className="absolute inset-0 rounded-full bg-primary/10 blur-3xl" />

        {/* Concentric rings */}
        {[1, 0.72, 0.46].map((scale, i) => (
          <motion.div
            key={i}
            className="absolute rounded-full border border-white/10"
            style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }}
            animate={{ opacity: [0.25, 0.6, 0.25] }}
            transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.3, ease: 'easeInOut' }}
          />
        ))}

        {/* Expanding ping pulse */}
        <motion.div
          className="absolute rounded-full border border-success/40"
          style={{ width: '46%', height: '46%' }}
          animate={{ scale: [1, 2.1], opacity: [0.5, 0] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut' }}
        />

        {/* Rotating sweep beam (conic gradient masked to a circle) */}
        <motion.div
          className="absolute rounded-full"
          style={{
            width: '100%',
            height: '100%',
            background:
              'conic-gradient(from 0deg, transparent 0deg, transparent 300deg, hsl(150 84% 45% / 0.45) 355deg, hsl(150 84% 45% / 0.75) 360deg)',
            maskImage: 'radial-gradient(circle, black 62%, transparent 63%)',
            WebkitMaskImage: 'radial-gradient(circle, black 62%, transparent 63%)',
          }}
          animate={{ rotate: 360 }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
        />

        {/* Page nodes lighting up as they're "scanned" */}
        {Array.from({ length: NODE_COUNT }).map((_, i) => {
          const angle = (i / NODE_COUNT) * Math.PI * 2;
          const radius = 88;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          return (
            <motion.div
              key={i}
              className="absolute w-2 h-2 rounded-full bg-success shadow-[0_0_10px_rgba(52,211,153,0.8)]"
              style={{ left: '50%', top: '50%', x, y, translateX: '-50%', translateY: '-50%' }}
              animate={{ opacity: [0.15, 1, 0.15], scale: [0.8, 1.3, 0.8] }}
              transition={{
                duration: 2.2,
                repeat: Infinity,
                delay: (i / NODE_COUNT) * 2.2,
                ease: 'easeInOut',
              }}
            />
          );
        })}

        {/* Core */}
        <motion.div
          className="relative z-10 flex items-center justify-center w-20 h-20 rounded-2xl glass-panel"
          animate={{ scale: [1, 1.06, 1] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <motion.div
            animate={{ opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="text-primary"
          >
            <Sparkles size={30} />
          </motion.div>
        </motion.div>
      </div>

      {/* Title */}
      <h1 className="mt-10 text-2xl font-display font-bold text-foreground text-glow text-center">
        Content Freshness Dashboard
      </h1>

      {/* Cycling status line */}
      <div className="mt-3 h-6 relative w-full max-w-sm text-center">
        <motion.p
          key={phase}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.4 }}
          className="text-sm text-muted-foreground font-medium absolute inset-0"
        >
          {PHASES[phase]}
          <span className="text-primary">…</span>
        </motion.p>
      </div>

      {/* Indeterminate progress shimmer */}
      <div className="mt-6 w-56 h-1 rounded-full bg-white/5 overflow-hidden">
        <motion.div
          className="h-full w-1/2 rounded-full bg-gradient-to-r from-primary via-success to-primary"
          animate={{ x: ['-120%', '240%'] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>
    </div>
  );
}
