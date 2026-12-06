"use client";
import { useState } from "react";
import { motion } from "motion/react";

export const TextHoverEffect = ({
  text,
  duration,
}: {
  text: string;
  duration?: number;
}) => {
  const [hovered, setHovered] = useState(false);

  return (
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 300 100"
      xmlns="http://www.w3.org/2000/svg"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="select-none"
    >
      <motion.text
        x="50%"
        y="50%"
        textAnchor="middle"
        dominantBaseline="middle"
        strokeWidth="0.3"
        className={`fill-transparent font-heading text-7xl font-extrabold transition-colors duration-300 ${
          hovered ? "stroke-[#39FF88]" : "stroke-white/15"
        }`}
        initial={{ strokeDashoffset: 1000, strokeDasharray: 1000 }}
        animate={{
          strokeDashoffset: 0,
          strokeDasharray: 1000,
        }}
        transition={{
          duration: duration ?? 4,
          ease: "easeInOut",
        }}
      >
        {text}
      </motion.text>
    </svg>
  );
};
